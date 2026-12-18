import FakerMethods from 'common/FakerMethods';
import { BIT, DATETIME, FLOAT, LONG_TEXT, NUMBER, STRUCTURED_TEXT, TEXT } from 'common/fieldTypes';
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
 */
export type ColumnOrigin = 'default' | 'null' | 'value' | 'generate';

export interface ColumnState {
   origin: ColumnOrigin;
   value: unknown;
   group: string | null;
   method: string | null;
   params: Record<string, string>;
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

/** `isForeignKey`: Generate is always offered, it picks existing values of the referenced table */
export function availableOrigins (field: TableField, isForeignKey = false): ColumnOrigin[] {
   if (field.generated) return ['default'];

   const origins: ColumnOrigin[] = [];
   if (hasDbDefault(field)) origins.push('default');
   if (field.nullable) origins.push('null');
   origins.push('value');
   if (isForeignKey || FakerMethods.getGroupsByType(fakerType(field)).length) origins.push('generate');
   return origins;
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
   if (!isSet(field.default) || field.default === 'NULL') return null;

   if ([...NUMBER, ...FLOAT].includes(field.type)) {
      const num = +field.default.replaceAll('\'', '');
      return Number.isNaN(num) ? null : num;
   }

   if ([...TEXT, ...LONG_TEXT, ...STRUCTURED_TEXT].includes(field.type))
      return field.default.includes('\'') ? field.default.split('\'')[1] : field.default;

   if (BIT.includes(field.type))
      return field.default.replaceAll('\'', '').replaceAll('b', '');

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
   origin === 'null' ||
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

export function blockingReason (fields: TableField[], states: Record<string, ColumnState>): BlockingReason {
   const missing = fields
      .filter(field => {
         const { origin, method } = states[field.name];
         return (origin === 'default' && isRequired(field)) || (origin === 'generate' && !method);
      })
      .map(field => field.name);

   if (missing.length) return { kind: 'missing', columns: missing };
   if (fields.every(field => states[field.name].origin === 'default')) return { kind: 'empty' };
   return null;
}

export function buildInsertRow (
   fields: TableField[],
   states: Record<string, ColumnState>,
   lengthOf: (field: TableField) => number | null
): InsertRowsParams['row'] {
   const row: InsertRowsParams['row'] = {};

   for (const field of fields) {
      const { origin, value, group, method, params } = states[field.name];
      const length = lengthOf(field);

      if (origin === 'null')
         row[field.name] = { group: 'manual', method: null, params: {}, value: null, length };
      else if (origin === 'value')
         row[field.name] = { group: 'manual', method: null, params: {}, value, length };
      else if (origin === 'generate')
         row[field.name] = { group, method, params, value: null, length };
   }

   return row;
}
