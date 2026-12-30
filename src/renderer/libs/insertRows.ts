import FakerMethods from 'common/FakerMethods';
import { BINARY, BIT, BLOB, DATETIME, FLOAT, LONG_TEXT, NUMBER, STRUCTURED_TEXT, TEXT } from 'common/fieldTypes';
import { TableField, TableForeign } from 'common/interfaces/antares';
import { InsertRowsParams } from 'common/interfaces/tableApis';
import { dateTimePattern, formatDateTime } from 'common/libs/dates';
import { parseEnumValues } from 'common/libs/enumValues';
import { fakerType, suggestGenerator } from 'common/libs/fakerAutofill';

/**
 * Where the value of a column comes from in the insert rows modal:
 * - default: the column is left out of the INSERT, the database applies its default
 * - null: an explicit NULL
 * - value: a value typed by the user
 * - generate: a fake data generator (group + method)
 * - file: a column of the file chosen in the modal
 */
export type ColumnOrigin = 'default' | 'null' | 'value' | 'generate' | 'file';

export interface ColumnState {
   origin: ColumnOrigin;
   value: unknown;
   group: string | null;
   method: string | null;
   params: Record<string, string>;
   /** Column of the file, with origin `file` */
   fileColumn?: string | null;
   /** The state before the file was chosen, to go back to without it */
   beforeFile?: ColumnState;
}

export type BlockingReason = null | { kind: 'missing'; columns: string[] } | { kind: 'empty' };

const isSet = (value: unknown) => value !== null && value !== undefined;

/** Columns the database fills by itself: auto increment, generated and "on update" */
const isAutomatic = (field: TableField) => !!field.autoIncrement || !!field.generated || !!field.onUpdate;

/** Whether leaving the column out of the INSERT is valid (nullable columns default to NULL) */
export function hasDbDefault (field: TableField): boolean {
   return isAutomatic(field) || !!field.nullable || isSet(field.default);
}

export function isRequired (field: TableField): boolean {
   return !hasDbDefault(field);
}

/** Binary columns whose value is typed (or chosen, for a foreign key): the others take the content of a file */
export const isTypedBinary = (field: TableField, isForeignKey = false) =>
   BINARY.includes(field.type) || (BLOB.includes(field.type) && (field.key === 'pri' || isForeignKey));

/**
 * `isForeignKey`: Generate is always offered, it picks existing values of the referenced table.
 * `hasFile`: a file is chosen, its columns can fill the column
 */
export function availableOrigins (field: TableField, isForeignKey = false, hasFile = false): ColumnOrigin[] {
   if (field.generated) return ['default'];

   const origins: ColumnOrigin[] = [];
   if (hasDbDefault(field)) origins.push('default');
   if (field.nullable) origins.push('null');
   origins.push('value');
   if (isForeignKey || FakerMethods.getGroupsByType(fakerType(field)).length) origins.push('generate');
   if (hasFile) origins.push('file');
   return origins;
}

/** Names compared without case, spaces, underscores and hyphens: "Customer ID" is customer_id, "E-mail" is email */
const comparableName = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, '');

/** Column of the file of each column of the table with the same name (automatic and generated columns excluded) */
export function matchFileColumns (fields: TableField[], fileColumns: string[]): Record<string, string> {
   const matches: Record<string, string> = {};
   for (const field of fields) {
      // Automatic columns stay to the database: explicit values fail (SQL Server) or skip the sequence (PostgreSQL)
      if (isAutomatic(field)) continue;
      const match = fileColumns.find(column => comparableName(column) === comparableName(field.name));
      if (match !== undefined) matches[field.name] = match;
   }
   return matches;
}

/** A file was chosen: the columns with a column of the same name take their values from it, the others stay */
export function applyFileColumns (fields: TableField[], states: Record<string, ColumnState>, fileColumns: string[]): Record<string, ColumnState> {
   const cleared = removeFileColumns(fields, states);
   const matches = matchFileColumns(fields, fileColumns);
   const applied = { ...cleared };
   for (const name in matches)
      applied[name] = { ...cleared[name], origin: 'file', fileColumn: matches[name], beforeFile: cleared[name] };
   return applied;
}

/** The file was removed: the columns taken from it go back to their state before it */
export function removeFileColumns (fields: TableField[], states: Record<string, ColumnState>): Record<string, ColumnState> {
   const removed = { ...states };
   for (const field of fields) {
      const state = states[field.name];
      if (!state) continue;
      if (state.beforeFile) removed[field.name] = state.beforeFile;
      else if (state.origin === 'file') removed[field.name] = { ...state, origin: hasDbDefault(field) ? 'default' : 'value', fileColumn: null };
   }
   return removed;
}

/** Columns of the file no column of the table takes */
export function ignoredFileColumns (states: Record<string, ColumnState>, fileColumns: string[]): string[] {
   const used = new Set(Object.values(states).filter(state => state.origin === 'file').map(state => state.fileColumn));
   return fileColumns.filter(column => !used.has(column));
}

/** What the database will put in the column when it is left out of the INSERT */
export function defaultHint (field: TableField): string {
   let hint: string;

   if (field.autoIncrement) hint = 'auto_increment';
   else if (field.generated) hint = field.generated;
   else if (isSet(field.default)) {
      const unquoted = /^'(.*)'$/s.exec(field.default);
      hint = unquoted && unquoted[1] !== '' ? unquoted[1] : field.default;
   }
   else if (field.nullable) hint = 'NULL';
   else hint = '';

   return field.onUpdate ? `${hint} · on update` : hint;
}

/** The default of the column as a value for the editor, to start from when the user switches to Value */
function editableDefault (field: TableField): unknown {
   if (!isSet(field.default) || field.default === 'NULL' || [...BLOB, ...BINARY].includes(field.type)) return null;

   if ([...NUMBER, ...FLOAT].includes(field.type)) {
      const num = +field.default.replaceAll('\'', '');
      return Number.isNaN(num) ? null : num;
   }

   if ([...TEXT, ...LONG_TEXT, ...STRUCTURED_TEXT].includes(field.type))
      return field.default.includes('\'') ? field.default.split('\'')[1] : field.default;

   if (BIT.includes(field.type))
      return /'([01]*)'/.exec(field.default)?.[1] ?? field.default; // b'101', or '101'::"bit" on PostgreSQL

   if (DATETIME.includes(field.type) && ['current_timestamp', 'now()'].some(term => field.default.toLowerCase().includes(term)))
      return formatDateTime(new Date(), dateTimePattern(field.datePrecision));

   if (field.enumValues) {
      const [value = field.default] = parseEnumValues(field.default); // Quoted, with a cast on PostgreSQL
      return value;
   }

   return field.default;
}

const state = (origin: ColumnOrigin, value: unknown = null): ColumnState => ({ origin, value, group: null, method: null, params: {} });

export function initialStates (fields: TableField[], rowToDuplicate?: Record<string, unknown>): Record<string, ColumnState> {
   const states: Record<string, ColumnState> = {};

   for (const field of fields) {
      if (isAutomatic(field)) {
         states[field.name] = state('default', editableDefault(field));
         continue;
      }

      if (!rowToDuplicate) {
         states[field.name] = state(hasDbDefault(field) ? 'default' : 'value', editableDefault(field) ?? '');
         continue;
      }

      const value = rowToDuplicate[field.name];

      if (value === null && field.nullable)
         states[field.name] = state('null');
      else if (typeof value !== 'object' || value === null)
         states[field.name] = state('value', value ?? '');
      else if (STRUCTURED_TEXT.includes(field.type))
         states[field.name] = state('value', JSON.stringify(value));
      else // Binary values can't be duplicated: the database default, or an empty value
         states[field.name] = state(hasDbDefault(field) ? 'default' : 'value', '');
   }

   return states;
}

export interface GeneratorOption {
   /** `group.method` */
   value: string;
   label: string;
   params?: string[];
}

export interface GeneratorGroup {
   group: string;
   label: string;
   methods: GeneratorOption[];
}

/** Generator of a foreign key: a random existing value of the referenced column, for every row */
export const FOREIGN_GENERATOR = { group: 'foreign', method: 'existing' };

const foreignParams = (keyUsage: TableForeign) =>
   ({ refSchema: keyUsage.refSchema, refTable: keyUsage.refTable, refField: keyUsage.refField });

/** State of a foreign key column on its generator */
export const foreignGeneratorState = (state: ColumnState, keyUsage: TableForeign): ColumnState =>
   ({ ...state, origin: 'generate', ...FOREIGN_GENERATOR, params: foreignParams(keyUsage) });

/**
 * Generators that fit the column, grouped by category, for a searchable select.
 * With `keyUsage` (foreign key) the existing values of the referenced table come first.
 */
export function generatorOptions (field: TableField, t: (key: string, named?: Record<string, unknown>) => string, keyUsage?: TableForeign): GeneratorGroup[] {
   const type = fakerType(field);

   const groups: GeneratorGroup[] = FakerMethods.getGroupsByType(type).map(({ name: group }) => ({
      group,
      label: t(`faker.${group}`),
      methods: FakerMethods.getMethods({ type, group }).map(method => ({
         value: `${group}.${method.name}`,
         label: t(`faker.${method.name}`),
         ...('params' in method ? { params: method.params as string[] } : {})
      }))
   }));

   if (keyUsage) {
      groups.unshift({
         group: FOREIGN_GENERATOR.group,
         label: t('database.foreignKey'),
         methods: [{
            value: `${FOREIGN_GENERATOR.group}.${FOREIGN_GENERATOR.method}`,
            label: t('database.existingValueOf', { table: keyUsage.refTable })
         }]
      });
   }

   return groups;
}

/** Whether the user already chose something for the column, that filling with fake data must keep */
const isSetByUser = ({ origin, value, method }: ColumnState) =>
   origin === 'null' || origin === 'file' ||
   (origin === 'value' && value !== '' && isSet(value)) ||
   (origin === 'generate' && !!method);

/**
 * "Fill with fake data": a generator for every column the user didn't set, guessed from its name, or from its type
 * when the column needs a value. Required foreign keys get existing values of the referenced table, optional ones
 * are left to the database. Automatic columns are left as they are.
 */
export function autofillStates (
   fields: TableField[],
   states: Record<string, ColumnState>,
   keyUsage: TableForeign[]
): Record<string, ColumnState> {
   const filled = { ...states };

   for (const field of fields) {
      const current = states[field.name];
      if (isAutomatic(field) || isSetByUser(current)) continue;

      const foreignKey = keyUsage.find(key => key.field === field.name);
      if (foreignKey) {
         if (isRequired(field)) filled[field.name] = foreignGeneratorState(current, foreignKey);
         continue;
      }

      const suggestion = suggestGenerator({ name: field.name, type: field.type, key: field.key, nullable: !isRequired(field) });
      if (suggestion)
         filled[field.name] = { ...current, origin: 'generate', group: suggestion.group, method: suggestion.method, params: {} };
   }

   return filled;
}

/** Nothing typed in a column that is not text: there's no SQL for it (an empty text is a value) */
const isEmptyValue = (field: TableField, value: unknown) =>
   (value === '' || value === undefined) && ![...TEXT, ...LONG_TEXT, ...STRUCTURED_TEXT].includes(field.type) && !field.enumValues;

export function blockingReason (fields: TableField[], states: Record<string, ColumnState>): BlockingReason {
   const missing = fields
      .filter(field => {
         const { origin, method, value, fileColumn } = states[field.name];
         return (origin === 'default' && isRequired(field)) ||
            (origin === 'generate' && !method) ||
            (origin === 'file' && !fileColumn) ||
            (origin === 'value' && isEmptyValue(field, value));
      })
      .map(field => field.name);

   if (missing.length) return { kind: 'missing', columns: missing };
   if (fields.every(field => states[field.name].origin === 'default')) return { kind: 'empty' };
   return null;
}

export function buildInsertRow (
   fields: TableField[],
   states: Record<string, ColumnState>,
   lengthOf: (field: TableField) => number | null,
   keyUsage: TableForeign[] = []
): InsertRowsParams['row'] {
   const row: InsertRowsParams['row'] = {};

   for (const field of fields) {
      const { origin, value, group, method, params, fileColumn } = states[field.name];
      const length = lengthOf(field);

      if (origin === 'null')
         row[field.name] = { group: 'manual', method: null, params: {}, value: null, length };
      else if (origin === 'value')
         row[field.name] = { group: 'manual', method: null, params: {}, value, length };
      else if (origin === 'generate')
         row[field.name] = { group, method, params, value: null, length };
      else if (origin === 'file')
         row[field.name] = { group: 'file', method: null, params: { column: fileColumn }, value: null, length };

      if (row[field.name] && isTypedBinary(field, keyUsage.some(key => key.field === field.name)))
         Object.assign(row[field.name], { isText: true, size: Number(field.charLength || field.length) || undefined });
   }

   return row;
}
