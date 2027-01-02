import { resolveCustomizations } from 'common/customizations/resolve';
import {
   ColumnCheck, ColumnFacts, ColumnKind, ConversionChoices, ConversionTarget, ConvertedColumn, ConvertedForeign, ConvertedIndex, ConvertedSchema, ConvertedTable,
   Difference, ModelColumn, ModelIndex, ModelSchema, ModelTable, NullCondition, SchemaFacts
} from 'common/interfaces/conversion';
import { ConversionRules, Customizations } from 'common/interfaces/customizations';

import { textSize } from '../importTypes';
import { ColumnGroup, columnGroups } from './columnGroups';
import { columnModel } from './columnModel';
import { convertDefault } from './defaults';
import { CascadePaths, sortByReferences } from './foreignKeys';
import { TargetNames } from './names';
import { TargetType, targetType } from './targetType';

/** Kinds stored as texts: the ones an index has a limit for */
const TEXTS: ColumnKind[] = ['text', 'enum', 'uuid', 'json', 'binary', 'other'];
/** Shortest length proposed for an indexed text of an empty table, if the index has place */
const EMPTY_LENGTH = 255;
/** Names made by the server: SQLite numbers its constraints, Firebird and SQLite have prefixes of their own */
const GENERATED_NAME = /^(?:\d+|PRIMARY|INTEG_\d+|RDB\$.*|sqlite_autoindex_.*)$/i;

/** Whether a schema has to be converted to go there, or its script can be run as it is */
export const isConversion = (source: Customizations, target: ConversionTarget['client']) => !source.copyTo.includes(target);

/** Rules of a destination, for the version of its server */
export const rulesOf = ({ client, version }: ConversionTarget) => {
   const customizations = resolveCustomizations(client, version?.number);
   if (!customizations.conversion || !customizations.importTypes) throw new Error(`Schemas can't be converted for ${client}`);
   return customizations;
};

/** Indexed columns of a table, foreign keys included: some engines make an index for them */
const keysOf = (table: ModelTable): ModelIndex[] => [
   ...table.indexes,
   ...table.foreigns.map(({ name, columns }) => ({ name, columns, type: 'INDEX' as const }))
];

/** Place each text has in the narrowest index it is in */
function indexShare (table: ModelTable, column: string, limit: number | undefined): number | undefined {
   if (!limit) return undefined;
   const shares = keysOf(table)
      .filter(({ columns }) => columns.includes(column))
      .map(({ columns }) => Math.floor(limit / columns.filter(name => TEXTS.includes(table.columns.find(item => item.name === name)?.kind)).length));
   return shares.length ? Math.min(...shares) : undefined;
}

/** What the rows have to tell before the conversion, by table and column */
export function neededChecks (schema: ModelSchema, target: ConversionTarget): Record<string, Record<string, ColumnCheck[]>> {
   const rules = rulesOf(target);
   const { conversion } = rules;
   const groupOf = columnGroups(schema, {});
   const needed: Record<string, Record<string, ColumnCheck[]>> = {};

   for (const table of schema.tables) {
      for (const column of table.columns) {
         const checks = (column.checks ?? []).filter(check => check !== 'invalid' || !(column.kind === 'float' && conversion.nonFinite));
         const type = targetType(groupOf(table.name, column.name).column, {}, rules);
         if (type.change?.code === 'digitsReduced' || type.change?.code === 'numberAsText') checks.push('digits');

         const share = TEXTS.includes(column.kind) ? indexShare(table, column.name, conversion.indexLength) : undefined;
         if ((share && (type.isLong || type.length > share)) || (column.kind === 'text' && column.length && checks.includes('mixed'))) checks.push('length');
         if (checks.length) (needed[table.name] ??= {})[column.name] = checks;
      }
   }
   return needed;
}

/** A type written by the user, as a column of the engine: DECIMAL(10,2), VARCHAR(50) */
export function parseType (client: ConversionTarget['client'], text: string): ModelColumn {
   const isOctets = / CHARACTER SET OCTETS\s*$/i.test(text);
   const [, name, size] = /^\s*([^()]*?)\s*(?:\(\s*([\d\s,]+)\s*\))?\s*$/.exec(text.replace(/ CHARACTER SET OCTETS\s*$/i, '')) ?? [null, text.trim(), undefined];
   const [length, scale] = (size ?? '').split(',').map(Number);
   const isMax = /\(\s*max\s*\)/i.test(text);
   const upper = name.toUpperCase();
   return columnModel(client, {
      name: '',
      type: isMax ? text.toUpperCase().replace(/\s/g, '') : /^BLOB SUB_TYPE (?:TEXT|1)$/.test(upper) ? 'BLOB-TEXT' : upper.replace(/ UNSIGNED$/, ''),
      unsigned: / UNSIGNED$/.test(upper),
      ...(isOctets ? { charset: 'OCTETS' } : {}),
      ...(size ? { numLength: length, numPrecision: length, charLength: length, datePrecision: length, numScale: scale ?? 0 } : {})
   });
}

class SchemaConversion {
   private readonly _rules: Customizations;
   private readonly _conversion: ConversionRules;
   private readonly _names: TargetNames;
   private readonly _groupOf: (table: string, column: string) => ColumnGroup;
   private readonly _differences: Difference[] = [];
   private readonly _tableNames = new Map<string, string>();
   private readonly _columnNames = new Map<string, Map<string, string>>();
   private readonly _cascades = new CascadePaths();

   constructor (private readonly _schema: ModelSchema, private readonly _target: ConversionTarget, private readonly _facts: SchemaFacts, private readonly _choices: ConversionChoices) {
      this._rules = rulesOf(_target);
      this._conversion = this._rules.conversion;
      this._names = new TargetNames(this._conversion);
      this._groupOf = columnGroups(_schema, _facts);
   }

   private _add (difference: Difference) {
      this._differences.push(difference);
   }

   /** The answer of the user to a difference, undefined if it doesn't solve it */
   private _solution (key: string) {
      return this._choices.solutions?.[key]?.trim() || undefined;
   }

   /** Name of a table or of a column: nobody else can choose another one */
   private _userName (scope: string, name: string, key: string, place: Pick<Difference, 'table' | 'column'>) {
      const isFree = (value: string) => !this._names.isTooLong(value) && !this._names.isUsed(scope, value);
      const solution = this._solution(key);
      if (!isFree(name)) {
         if (solution && isFree(solution)) this._add({ code: 'renamed', level: 'adapted', ...place, from: name, to: solution });
         else this._add({ code: 'nameNotAllowed', level: 'unresolved', ...place, name, key, solutions: ['name'], proposal: this._names.propose(scope, name) });
      }
      const chosen = isFree(name) ? name : solution && isFree(solution) ? solution : this._names.propose(scope, name);
      this._names.use(scope, chosen);
      return chosen;
   }

   private _assignNames () {
      const taken = this._target.takenNames ?? [];
      const copied = this._schema.tables.map(({ name }) => name);
      const isCopied = (name: string) => copied.some(table => this._conversion.sameNameIgnoringCase ? table.toLowerCase() === name.toLowerCase() : table === name);
      // The names of the replaced tables are free, the tables that are there are asked to the user apart
      for (const { name, table } of taken)
         if (!isCopied(table ?? name)) this._names.use('schema', name);

      for (const table of this._schema.tables) {
         const name = this._userName('tables', table.name, `table:${table.name}`, { table: table.name });
         this._tableNames.set(table.name, name);
         this._names.use('schema', name);

         const names = new Map<string, string>();
         for (const column of table.columns)
            names.set(column.name, this._userName(`columns ${table.name}`, column.name, `column:${table.name}.${column.name}`, { table: table.name, column: column.name }));
         this._columnNames.set(table.name, names);
      }
   }

   private _columnName (table: string, column: string) {
      return this._columnNames.get(table)?.get(column) ?? column;
   }

   /** Name of an index or a constraint: changed by itself where it's not allowed */
   private _objectName (table: string, wanted: string, byTable: boolean | undefined, suggestion: string) {
      const scope = byTable ? `objects ${table}` : 'schema';
      const isGenerated = !wanted || GENERATED_NAME.test(wanted);
      const target = this._tableNames.get(table);
      const name = this._names.propose(scope, isGenerated ? suggestion : wanted, `${target}_${wanted}`);
      this._names.use(scope, name);
      if (!isGenerated && name !== wanted) this._add({ code: 'renamed', level: 'adapted', table, from: wanted, to: name });
      return name;
   }

   /** Texts of an index shortened to the values they have. The indexes with one that doesn't fit are left out */
   private _shortenIndexed () {
      const { indexLength, indexesLongTexts } = this._conversion;
      const tooLong = new Set<ModelColumn>();
      if (!indexLength) return tooLong;

      for (const table of this._schema.tables) {
         for (const column of table.columns.filter(({ kind }) => TEXTS.includes(kind))) {
            const share = indexShare(table, column.name, indexLength);
            if (!share || this._choices.types?.[table.name]?.[column.name]) continue;
            const group = this._groupOf(table.name, column.name);
            const type = targetType(group.column, group.facts, this._rules);
            if (!type.isLong && !(type.length > share)) continue;

            const longest = group.facts.length;
            const canShorten = group.column.kind === 'binary' ? !!this._conversion.types.binary : ['text', 'other'].includes(group.column.kind);
            if (longest > share || !(canShorten || indexesLongTexts)) {
               tooLong.add(column);
               continue;
            }
            if (indexesLongTexts) continue;

            const size = Math.min(share, longest ? textSize(longest) ?? share : EMPTY_LENGTH);
            this._add({ code: 'textShortened', level: 'adapted', table: table.name, column: column.name, from: column.type, to: String(size) });
            if (group.column.kind === 'other') group.facts.length = size;
            group.column = { ...group.column, length: size, isFixed: false };
            // Shorter than declared: no value is longer
            if (group.column.kind === 'text') group.facts = { ...group.facts, length: longest };
         }
      }
      return tooLong;
   }

   private _columnType (table: ModelTable, column: ModelColumn): TargetType {
      const chosen = this._choices.types?.[table.name]?.[column.name]?.trim();
      const group = this._groupOf(table.name, column.name);
      const proposed = targetType(group.column, group.facts, this._rules);
      if (!chosen || chosen === proposed.type) {
         if (proposed.change || group.members.length === 1) return proposed;
         // The type of the group can be larger than its own
         const alone = targetType(column, this._facts[table.name]?.[column.name] ?? {}, this._rules);
         return { ...proposed, change: alone.type === proposed.type ? alone.change : { code: 'typeAdapted', level: 'adapted' } };
      }

      const model = parseType(this._target.client, chosen);
      return {
         type: chosen,
         // The checks on the values go on only if they are still texts
         kind: column.kind === 'enum' && model.kind === 'text' ? 'enum' : model.kind,
         isFixed: model.isFixed,
         isLong: ['text', 'binary', 'json', 'other'].includes(model.kind) && !model.length,
         length: model.length,
         change: { code: 'typeAdapted', level: 'adapted' }
      };
   }

   /** Long texts of a table with too many bytes in a row go apart, from the longest one */
   private _fitRow (table: ModelTable, types: Map<string, TargetType>) {
      const { rowLength, types: { longText } } = this._conversion;
      if (!rowLength) return;
      const indexed = new Set(keysOf(table).flatMap(({ columns }) => columns));
      const bytes = () => [...types.values()].reduce((total, type) => total + (type.length ?? 0) * (type.kind === 'binary' ? 1 : 4) + 8, 0);
      while (bytes() > rowLength) {
         const [longest] = [...types]
            .filter(([name, type]) => type.kind === 'text' && type.length && !indexed.has(name) && !this._choices.types?.[table.name]?.[name])
            .sort(([, a], [, b]) => b.length - a.length);
         if (!longest) return;
         types.set(longest[0], { type: longText, kind: 'text', isLong: true, change: { code: 'typeAdapted', level: 'adapted' } });
      }
   }

   private _numbered (table: ModelTable, types: Map<string, TargetType>): string | undefined {
      const { autoIncrement } = this._conversion;
      const primary = table.indexes.find(({ type }) => type === 'PRIMARY');
      const isKey = (column: string) => autoIncrement === 'primaryKey'
         ? primary?.columns.length === 1 && primary.columns[0] === column
         : autoIncrement !== 'key' || table.indexes.some(({ columns, where }) => columns[0] === column && !where);
      return table.columns.find(column => column.autoIncrement && types.get(column.name).kind === 'integer' && isKey(column.name))?.name;
   }

   private _convertColumn (table: ModelTable, column: ModelColumn, type: TargetType, numbered: string | undefined): ConvertedColumn {
      const { types: { longText }, comments, autoIncrement } = this._conversion;
      const place = { table: table.name, column: column.name };
      const facts: ColumnFacts = this._facts[table.name]?.[column.name] ?? {};
      if (type.change) this._add({ ...type.change, ...place, from: column.type, to: type.type });

      const primary = table.indexes.find(index => index.type === 'PRIMARY');
      const isPrimary = !!primary?.columns.includes(column.name);
      const converted: ConvertedColumn = {
         source: column.name,
         name: this._columnName(table.name, column.name),
         type: type.type,
         kind: type.kind,
         sourceKind: column.kind,
         nullable: column.nullable && !isPrimary,
         ...(column.isFixed ? { isFixed: true } : {})
      };

      const isInvalid = !!facts.invalid && !facts.mixed && !['enum', 'time'].includes(column.kind) && !TEXTS.includes(type.kind);
      if (isInvalid) {
         const count = facts.invalid;
         const key = `invalid:${table.name}.${column.name}`;
         const solution = this._solution(key);
         const solutionKind = ['date', 'timestamp', 'timestamptz'].includes(column.kind) ? 'date' as const : 'number' as const;
         const isReplacement = solution && (solutionKind === 'date' ? /^\d{4}-\d{2}-\d{2}$/.test(solution) && !isNaN(Date.parse(solution)) : /^[+-]?\d+(?:\.\d+)?$/.test(solution));
         converted.invalidValue = null;

         if (isReplacement) {
            converted.invalidValue = solution;
            this._add({ code: 'invalidReplaced', level: 'lossy', ...place, count, to: solution });
         }
         else if (converted.nullable || (solution === 'nullable' && !isPrimary)) {
            converted.nullable = true;
            this._add({ code: 'invalidAsNull', level: 'lossy', ...place, count });
         }
         else {
            this._add({
               code: 'invalidValues',
               level: 'unresolved',
               ...place,
               count,
               key,
               solutions: isPrimary ? [solutionKind] : ['nullable', solutionKind],
               proposal: isPrimary ? undefined : 'nullable'
            });
         }
      }

      if (column.isGenerated) this._add({ code: 'generatedColumn', level: 'lossy', ...place });
      if (column.hasOnUpdate) this._add({ code: 'onUpdateLost', level: 'lossy', ...place });
      if (column.autoIncrement) {
         if (numbered === column.name || (autoIncrement === 'any' && type.kind === 'integer')) {
            converted.autoIncrement = true;
            converted.nullable = false;
         }
         else this._add({ code: 'autoIncrementLost', level: 'lossy', ...place });
      }

      if (column.default) {
         // MySQL has no defaults for the texts stored apart
         const isLongText = !!type.isLong && longText === 'LONGTEXT';
         const value = convertDefault(column.default, type.kind, { now: this._now(type), isLongText });
         if (value) converted.default = value;
         else this._add({ code: 'defaultLost', level: 'lossy', ...place, from: 'value' in column.default ? String(column.default.value) : 'CURRENT_TIMESTAMP' });
      }

      if (column.comment) {
         if (comments) converted.comment = column.comment;
         else this._add({ code: 'commentLost', level: 'lossy', ...place });
      }
      return converted;
   }

   /** The current date or time as the default of a type */
   private _now ({ type, kind }: TargetType) {
      if (!['date', 'time', 'timestamp', 'timestamptz'].includes(kind)) return undefined;
      const [, name, precision = ''] = /^([^()]+?)\s*(\(\d+\))?$/.exec(type) ?? [];
      return this._rules.currentDefaults?.[name]?.replace('{precision}', precision);
   }

   /** The predicate of a partial index, only if it's a list of columns with or without a value: undefined for any other */
   private _predicate (table: ModelTable, where: string): NullCondition[] | undefined {
      const parts = where.replace(/[()]/g, ' ').trim().split(/\s+AND\s+/i);
      const conditions = parts.map(part => {
         const match = /^(?:"((?:[^"]|"")+)"|\[([^\]]+)\]|`([^`]+)`|(\w+))\s+IS\s+(NOT\s+)?NULL$/i.exec(part.trim());
         const name = match?.slice(1, 5).find(Boolean)?.replaceAll('""', '"');
         const column = table.columns.find(item => item.name === name) ?? table.columns.find(item => item.name.toLowerCase() === name?.toLowerCase());
         return column ? { column: column.name, isNull: !match[5] } : null;
      });
      return conditions.includes(null) ? undefined : conditions;
   }

   private _convertIndexes (table: ModelTable, columns: ConvertedColumn[], tooLong: Set<ModelColumn>): Pick<ConvertedTable, 'indexes' | 'primaryKey'> {
      const { singleNullInUnique, indexNamesByTable } = this._conversion;
      const target = this._tableNames.get(table.name);
      const targetColumns = (names: string[]) => names.map(name => this._columnName(table.name, name));
      const indexes: ConvertedIndex[] = [];
      let primaryKey: ConvertedTable['primaryKey'];
      const primary = table.indexes.find(({ type }) => type === 'PRIMARY');

      for (const index of table.indexes) {
         // SQLite has an index of its own for the primary key
         if (index.type === 'UNIQUE' && GENERATED_NAME.test(index.name) && index.columns.join('\n') === primary?.columns.join('\n')) continue;

         const longColumn = table.columns.find(column => index.columns.includes(column.name) && tooLong.has(column));
         if (longColumn) {
            const isPrimary = index.type === 'PRIMARY';
            this._add({ code: isPrimary ? 'primaryKeySkipped' : 'indexTooLong', level: 'excluded', table: table.name, column: longColumn.name, name: index.name });
            continue;
         }

         if (index.type === 'PRIMARY') {
            // Its name is never asked for: the server has its own
            const name = this._names.propose('schema', `${target}_pk`);
            this._names.use('schema', name);
            primaryKey = { name, columns: targetColumns(index.columns) };
            continue;
         }

         let where: NullCondition[] | undefined;
         if (index.where) {
            const predicate = this._predicate(table, index.where);
            const isCovered = index.type === 'UNIQUE' && predicate?.every(({ column, isNull }) => !isNull && index.columns.includes(column));
            // Unique among the rows with a value: what every UNIQUE is, except in SQL Server
            const isPlain = isCovered && !singleNullInUnique;
            if (!predicate || (!isPlain && !this._rules.partialIndexes)) {
               this._add({ code: 'partialIndex', level: 'excluded', table: table.name, name: index.name, from: index.where });
               continue;
            }
            if (!isPlain) where = predicate.map(({ column, isNull }) => ({ column: this._columnName(table.name, column), isNull }));
         }

         const isReferenced = this._schema.tables.some(({ foreigns }) => foreigns.some(({ refTable, refColumns }) =>
            refTable === table.name && refColumns.length === index.columns.length && refColumns.every(name => index.columns.includes(name))));
         const nullable = columns.filter(({ source, nullable }) => nullable && index.columns.includes(source));
         if (index.type === 'UNIQUE' && singleNullInUnique && !where && nullable.length && !isReferenced)
            where = nullable.map(({ name }) => ({ column: name, isNull: false }));

         const suffix = index.type === 'UNIQUE' ? 'uq' : 'idx';
         indexes.push({
            type: index.type,
            name: this._objectName(table.name, index.name, indexNamesByTable, `${target}_${targetColumns(index.columns).join('_')}_${suffix}`),
            columns: targetColumns(index.columns),
            ...(where ? { where } : {})
         });
      }

      for (const { name, type } of table.skippedIndexes)
         this._add({ code: 'indexSkipped', level: 'excluded', table: table.name, name, from: type });
      return { indexes, ...(primaryKey ? { primaryKey } : {}) };
   }

   private _convertForeigns (table: ModelTable, tables: ConvertedTable[]): ConvertedForeign[] {
      const { constraintNamesByTable, singleCascadePath } = this._conversion;
      const own = tables.find(({ source }) => source === table.name);
      const converted: ConvertedForeign[] = [];

      for (const foreign of table.foreigns) {
         const place = { table: table.name, name: foreign.name, to: foreign.refTable };
         const parent = foreign.refSchema === this._schema.name ? tables.find(({ source }) => source === foreign.refTable) : undefined;
         if (!parent) {
            this._add({ code: 'foreignKeyOutside', level: 'excluded', ...place });
            continue;
         }

         const refColumns = foreign.refColumns.map(name => this._columnName(foreign.refTable, name));
         const columns = foreign.columns.map(name => this._columnName(table.name, name));
         const isKey = [parent.primaryKey, ...parent.indexes.filter(({ type, where }) => type === 'UNIQUE' && !where)]
            .some(key => key?.columns.length === refColumns.length && refColumns.every(name => key.columns.includes(name)));
         const typeOf = ({ columns }: ConvertedTable, name: string) => columns.find(column => column.name === name)?.type;
         const isSameType = columns.every((name, i) => typeOf(own, name) === typeOf(parent, refColumns[i]));
         if (!isKey || !isSameType) {
            this._add({ code: 'foreignKeyTypes', level: 'excluded', ...place });
            continue;
         }

         const action = (event: 'onUpdate' | 'onDelete') => {
            // Without deferred checks they are the same
            const wanted = (foreign[event] || 'NO ACTION').toUpperCase().replace('RESTRICT', 'NO ACTION');
            const isKnown = wanted === 'NO ACTION' || this._rules.foreignActions.includes(wanted);
            const isAllowed = isKnown && (!singleCascadePath || this._cascades.accept(event, wanted, { from: parent.name, to: own.name }));
            if (isAllowed) return wanted;
            this._add({ code: 'foreignKeyAction', level: 'lossy', ...place, from: `${event === 'onUpdate' ? 'ON UPDATE' : 'ON DELETE'} ${wanted}` });
            return 'NO ACTION';
         };

         converted.push({
            name: this._objectName(table.name, foreign.name, constraintNamesByTable, `${own.name}_${columns.join('_')}_fk`),
            columns,
            refTable: parent.name,
            refColumns,
            onUpdate: action('onUpdate'),
            onDelete: action('onDelete')
         });
      }
      return converted;
   }

   private _convertTable (table: ModelTable, tooLong: Set<ModelColumn>): ConvertedTable {
      const name = this._tableNames.get(table.name);
      const types = new Map(table.columns.map(column => [column.name, this._columnType(table, column)]));
      this._fitRow(table, types);
      const numbered = this._numbered(table, types);
      const columns = table.columns.map(column => this._convertColumn(table, column, types.get(column.name), numbered));

      const checks = table.columns.filter(column => column.kind === 'enum' && types.get(column.name).kind === 'enum').map(column => {
         const target = this._columnName(table.name, column.name);
         // MySQL keeps an empty text for the values that were refused
         const values = [...column.values, ...(this._facts[table.name]?.[column.name]?.invalid ? [''] : [])];
         return { name: this._objectName(table.name, '', this._conversion.constraintNamesByTable, `${name}_${target}_check`), column: target, values };
      });
      if (table.partitions?.length) this._add({ code: 'partitionMerged', level: 'adapted', table: table.name, count: table.partitions.length });
      if (table.hasRowSecurity) this._add({ code: 'rowSecurityLost', level: 'lossy', table: table.name });
      if (table.kind === 'temporary') this._add({ code: 'temporaryTable', level: 'lossy', table: table.name });
      if (table.kind === 'external') this._add({ code: 'externalTable', level: 'adapted', table: table.name });
      for (const check of table.checks) this._add({ code: 'checkSkipped', level: 'excluded', table: table.name, name: check });
      if (table.comment && !this._conversion.comments) this._add({ code: 'commentLost', level: 'lossy', table: table.name });

      return {
         source: table.name,
         name,
         ...(table.comment && this._conversion.comments ? { comment: table.comment } : {}),
         columns,
         ...this._convertIndexes(table, columns, tooLong),
         checks,
         foreigns: []
      };
   }

   run (): ConvertedSchema {
      this._assignNames();
      const tooLong = this._shortenIndexed();
      let tables = this._schema.tables.map(table => this._convertTable(table, tooLong));
      this._schema.tables.forEach((table, i) => {
         tables[i].foreigns = this._convertForeigns(table, tables);
      });

      if (this._conversion.orderedForeignKeys) {
         const { sorted, cut } = sortByReferences(tables, tables.flatMap(({ name, foreigns }) => foreigns.map(({ refTable }) => ({ table: name, refTable }))));
         tables = sorted.map(table => ({
            ...table,
            foreigns: table.foreigns.filter(({ name, refTable }) => {
               if (!cut.some(item => item.table === table.name && item.refTable === refTable)) return true;
               this._add({ code: 'foreignKeyCycle', level: 'excluded', table: table.source, name, to: refTable });
               return false;
            })
         }));
      }

      for (const { type, name } of this._schema.skippedObjects) this._add({ code: 'objectSkipped', level: 'excluded', from: type, name });
      return { tables, differences: this._differences };
   }
}

/**
 * The tables of a schema for another engine, with everything that is not the same there. Pure: nothing is read nor
 * written. `facts`: the answers to `neededChecks()`.
 */
export function convertSchema (schema: ModelSchema, target: ConversionTarget, facts: SchemaFacts = {}, choices: ConversionChoices = {}): ConvertedSchema {
   return new SchemaConversion(schema, target, facts, choices).run();
}
