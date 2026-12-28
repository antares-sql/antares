import {
   DiffChange, DiffObject, DiffRename, DiffRiskReason, SchemaDiff, SchemaSnapshot, SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotTable
} from 'common/interfaces/schemaDiff';
import { changeKey, objectKey } from 'common/libs/schemaDiff/migrationItems';
import { foldName, namesIn } from 'common/libs/schemaDiff/names';
import { canonicalDefault } from 'common/libs/schemaDiff/normalize';
import { applyRenames, RenamedSnapshot } from 'common/libs/schemaDiff/renames';
import { typeLimit } from 'common/libs/schemaDiff/typeRisk';

import { createRelocator } from '../../schemaDiff/relocateNames';
import { QueryDialect } from './QueryDialect';

export interface RowCheckInput {
   source: SchemaSnapshot;
   target: SchemaSnapshot;
   /** Of the two, with the changes of name */
   diff: SchemaDiff;
   renames: DiffRename[];
   /** Of the connection of the destination */
   dialect?: QueryDialect;
}

/** How the rows are counted. The conditions on the same `from` can be counted together */
type RowCount = { from: string; condition?: string } | { sql: string } | { rows: 0 | null };

export type RowCheck = { key: string; reason: DiffRiskReason; isTolerated?: true; /** Reads no rows, and fails if the table is not there */ probe: string } & RowCount;

/** Changed by the script before the rest is added: what there is now says nothing */
const CHANGED_VALUES: DiffRiskReason[] = ['lossyConversion', 'replacedValues', 'encoding'];

const UNKNOWN = { rows: null as null };
const NONE = { rows: 0 as const };

/**
 * Queries that count, in the destination, the rows each risky difference of a comparison is about: the ones that would stop
 * the script, or the ones that lose something. They only read, and answer numbers. What can't be known before the change (the
 * values of a column the script fills, or computes) is told as unknown. The class of each engine
 * (engines/<engine>/<Engine>RowCheckWriter.ts) has what its server does in another way.
 */
export abstract class RowCheckWriter {
   protected readonly _dialect: QueryDialect;
   private readonly _source: SchemaSnapshot;
   protected readonly _target: SchemaSnapshot;
   private readonly _diff: SchemaDiff;
   private readonly _renamed: RenamedSnapshot;
   private readonly _relocate: (sql: string) => string;

   constructor ({ source, target, diff, renames }: RowCheckInput, dialect: QueryDialect) {
      this._dialect = dialect;
      this._source = source;
      this._target = target;
      this._diff = diff;
      this._renamed = applyRenames(target, source, renames);
      this._relocate = createRelocator(source, target, name => this._id(name));
   }

   // What each engine does in its way

   protected _ref (name: string, schema = this._target.name) {
      return `${this._id(schema)}.${this._id(name)}`;
   }

   /** Rows with empty values an unique index accepts many times: with one of them, or only if they are all empty */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _repeatableNulls (index: SnapshotIndex): 'any' | 'all' | 'none' {
      return 'any';
   }

   protected _asText (value: string) {
      return `CAST(${value} AS VARCHAR(100))`;
   }

   /** Without the spaces at the end: they are cut without an error */
   protected _length (text: string, isBytes: boolean) {
      return `${isBytes ? 'OCTET_LENGTH' : 'CHAR_LENGTH'}(RTRIM(${text}))`;
   }

   /** The declared type limits nothing */
   protected readonly _hasLooseTypes: boolean = false;

   /** Risks the server accepts the rows of */
   protected readonly _tolerated: DiffRiskReason[] = [];

   /** The rows get the default of a new column also if it accepts NULL */
   protected readonly _fillsNullable: boolean = true;

   /** A constant with the type of its column */
   protected _constant (value: string, type: string) {
      return `CAST(${value} AS ${type})`;
   }

   // Names

   protected _id (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _fold (name: string) {
      return foldName(this._target.client, name);
   }

   private _isSame (a: string, b: string) {
      return this._fold(a) === this._fold(b);
   }

   private _oldTable (object: DiffObject) {
      return this._renamed.tables.get(object.target.name) ?? object.target.name;
   }

   /** Columns of the table a text of the source uses */
   private _columnsIn (text: string | undefined, object: DiffObject): string[] {
      if (!text) return [];
      const { all } = namesIn(text, { client: this._source.client, schema: this._source.name }, false);
      return (object.source as SnapshotTable).columns.map(({ name }) => name).filter(name => all.has(this._fold(name)));
   }

   // Values

   /** What a new column has in the rows already there, if it's the same for all of them */
   private _newValue (column: SnapshotColumn): string | null {
      if (column.generated || column.autoIncrement) return null;
      if (column.nullable && !this._fillsNullable) return 'NULL';
      const value = canonicalDefault(column, { client: this._source.client, schema: this._source.name });
      if (value === null) return column.nullable ? 'NULL' : null;
      return /^(?:'.*'|-?[\d.]+(?:e[+-]?\d+)?|true|false)$/is.test(value) ? value : null;
   }

   /** The new columns among some of a table, null if the values of one of them can't be known */
   private _newColumns (object: DiffObject, names: string[]): SnapshotColumn[] | null {
      const added: SnapshotColumn[] = [];
      for (const name of new Set(names)) {
         const change = object.changes.find(({ kind, status, name: changed }) => kind === 'column' && status !== 'drop' && this._isSame(changed, name));
         if (!change) continue;
         const column = change.source as SnapshotColumn;
         if (change.status === 'create') {
            if (this._newValue(column) === null) return null;
            added.push(column);
         }
         else if (change.reasons.some(reason => CHANGED_VALUES.includes(reason)) || change.properties.some(({ name: property }) => property === 'generated')) return null;
      }
      return added;
   }

   /** The rows of a table as if its columns already had the names of the source, with the new ones it needs */
   private _from (object: DiffObject, added: SnapshotColumn[], alias = object.name) {
      const ref = this._ref(this._oldTable(object));
      const names = this._renamed.columns.get(object.target.name);
      if (!names && !added.length) return `${ref} AS ${this._id(alias)}`;
      const columns = [
         ...(object.target as SnapshotTable).columns.map(({ name }) => names?.has(name) ? `${this._id(names.get(name))} AS ${this._id(name)}` : this._id(name)),
         ...added.map(column => `${this._constant(this._newValue(column), this._relocate(column.type))} AS ${this._id(column.name)}`)
      ];
      return `(SELECT ${columns.join(', ')} FROM ${ref}) AS ${this._id(alias)}`;
   }

   // Risks

   private _duplicates (object: DiffObject, index: SnapshotIndex): RowCount {
      const names = index.parts.flatMap(({ column, expression }) => column === undefined ? this._columnsIn(expression, object) : [column]);
      const isNumbered = (name: string) => object.changes.some(({ kind, status, name: added, source }) => kind === 'column' && status === 'create' && this._isSame(added, name) && !!(source as SnapshotColumn).autoIncrement);
      if (index.parts.some(({ column }) => column !== undefined && isNumbered(column))) return NONE;
      const added = this._newColumns(object, [...names, ...this._columnsIn(index.where, object)]);
      if (!added) return UNKNOWN;

      const parts = index.parts.map(({ column, expression, prefix, modifiers }) => {
         const value = column === undefined ? `(${this._relocate(expression)})` : this._id(column);
         const collation = /\bCOLLATE\s+(?:"(?:[^"]|"")+"|\w+)/i.exec(modifiers ?? '')?.[0];
         return `${prefix ? this._dialect.leftText(value, prefix) : value}${collation ? ` ${collation}` : ''}`;
      });
      const nulls = this._repeatableNulls(index);
      const conditions = [
         ...(index.where ? [`(${this._relocate(index.where)})`] : []),
         ...(nulls === 'none' ? [] : [`(${parts.map(part => `${part} IS NOT NULL`).join(nulls === 'any' ? ' AND ' : ' OR ')})`])
      ];
      const total = this._id('total');
      const groups = `SELECT COUNT(*) AS ${total} FROM ${this._from(object, added)}${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''} GROUP BY ${parts.join(', ')} HAVING COUNT(*) > 1`;
      return { sql: `SELECT SUM(${total}) AS ${total} FROM (${groups}) AS ${this._id('repeated')}` };
   }

   private _orphans (object: DiffObject, { columns, refSchema, refTable, refColumns, extra = '' }: SnapshotForeign): RowCount {
      const added = this._newColumns(object, columns);
      if (!added) return UNKNOWN;
      const [child, parent] = ['child', 'parent'].map(name => this._id(name));
      const value = (name: string) => `${child}.${this._id(name)}`;
      const isWritten = columns.map(name => `${value(name)} IS NOT NULL`).join(/\bMATCH FULL\b/i.test(extra) ? ' OR ' : ' AND ');
      const from = this._from(object, added, 'child');

      let parentRows: string;
      if (refSchema && !this._isSame(refSchema, this._source.name)) parentRows = `${this._ref(refTable, refSchema)} AS ${parent}`;
      else {
         const other = this._diff.objects.find(({ type, name, source }) => type === 'table' && source && this._isSame(name, refTable));
         if (!other) return UNKNOWN;
         if (!other.target) return { from, condition: `(${isWritten})` }; // Nothing in it yet
         const addedThere = this._newColumns(other, refColumns);
         if (!addedThere) return UNKNOWN;
         parentRows = this._from(other, addedThere, 'parent');
      }
      const isIt = refColumns.map((name, i) => `${parent}.${this._id(name)} = ${value(columns[i])}`).join(' AND ');
      return { sql: `SELECT COUNT(*) AS ${this._id('total')} FROM ${from} WHERE (${isWritten}) AND NOT EXISTS (SELECT 1 FROM ${parentRows} WHERE ${isIt})` };
   }

   private _invalidRows (object: DiffObject, { clause }: SnapshotCheck): RowCount {
      const added = this._newColumns(object, this._columnsIn(clause, object));
      return added ? { from: this._from(object, added), condition: `NOT (${this._relocate(clause)})` } : UNKNOWN;
   }

   private _tooLong (object: DiffObject, before: SnapshotColumn, after: SnapshotColumn): RowCount {
      if (this._hasLooseTypes) return NONE;
      const limit = typeLimit(this._target.client, before.type, after.type);
      if (!limit) return UNKNOWN;
      const value = this._id(before.name);
      const condition = () => {
         if ('length' in limit) return `${this._length(limit.isText ? value : this._asText(value), limit.isBytes)} > ${limit.length}`;
         if ('values' in limit) return `${this._asText(value)} NOT IN (${limit.values.map(item => this._dialect.quoteString(item)).join(', ')})`;
         return `(${value} < ${limit.min} OR ${value} > ${limit.max})`;
      };
      return { from: this._from(object, []), condition: condition() };
   }

   /** Nothing for the risks that are not about the rows */
   private _count (reason: DiffRiskReason, object: DiffObject, { source, target }: Partial<DiffChange> = {}): RowCount | undefined {
      const withValue = (column: SnapshotColumn, isEmpty = false) => ({ from: this._from(object, []), condition: `${this._id(column.name)} IS ${isEmpty ? '' : 'NOT '}NULL` });
      /** It's added without reading the rows */
      const isUnchecked = /\b(?:NOT VALID|NOT ENFORCED|DISABLED)\b/.test((source as SnapshotCheck)?.extra ?? '');
      switch (reason) {
         case 'nulls': return (source as SnapshotColumn).generated ? UNKNOWN : withValue(target as SnapshotColumn, true);
         case 'missingValues':
         case 'dropTable': return { from: this._from(object, []) };
         case 'dropColumn':
         case 'lossyConversion':
         case 'replacedValues': return withValue(target as SnapshotColumn);
         case 'duplicates': return this._duplicates(object, source as SnapshotIndex);
         case 'orphans': return isUnchecked ? NONE : this._orphans(object, source as SnapshotForeign);
         case 'invalidRows': return isUnchecked ? NONE : this._invalidRows(object, source as SnapshotCheck);
         case 'shorterType': return this._tooLong(object, target as SnapshotColumn, source as SnapshotColumn);
         default: return undefined;
      }
   }

   get checks (): RowCheck[] {
      return this._diff.objects.filter(({ type, target }) => type === 'table' && target).flatMap(object => {
         const key = objectKey(object);
         const probe = `SELECT COUNT(*) AS ${this._id('total')} FROM ${this._ref(this._oldTable(object))} WHERE 1 = 0`;
         const parts = object.status === 'drop' ? [{ key, reasons: object.reasons, change: undefined }] : object.changes.map(change => ({ key: changeKey(key, change), reasons: change.reasons, change }));
         return parts.flatMap(({ key, reasons, change }) => reasons.flatMap((reason): RowCheck[] => {
            const count = this._count(reason, object, change);
            return count ? [{ key, reason, probe, ...(this._tolerated.includes(reason) ? { isTolerated: true } : {}), ...count }] : [];
         }));
      });
   }

   /** Counts for some conditions with one reading of the rows, as `c0`, `c1`... */
   countTogether (from: string, conditions: (string | undefined)[]): string {
      if (conditions.length === 1) return `SELECT COUNT(*) AS ${this._id('c0')} FROM ${from}${conditions[0] ? ` WHERE ${conditions[0]}` : ''}`;
      const counts = conditions.map((condition, i) => `${condition ? `SUM(CASE WHEN ${condition} THEN 1 ELSE 0 END)` : 'COUNT(*)'} AS ${this._id(`c${i}`)}`);
      return `SELECT ${counts.join(', ')} FROM ${from}`;
   }
}
