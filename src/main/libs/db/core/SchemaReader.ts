import * as antares from 'common/interfaces/antares';
import { ColumnCheck, ColumnFacts, ModelColumn, ModelForeign, ModelIndex, ModelSchema, ModelTable, SkippedIndex, SkippedObject, TakenName } from 'common/interfaces/conversion';
import { columnModel, SourceField } from 'common/libs/conversion/columnModel';

import { CopyValue, readValue } from '../../dataCopy/values';
import { DatabaseClient, hasCapability, TableRef } from './contracts';

export interface IndexRow { name: string; column: string | null; type: string; indexType?: string | null; where?: string }

interface StructureRow extends Omit<antares.SchemaInfos, 'size'> {
   triggerFunctions?: { name: string }[];
}

type Measure = Partial<Record<keyof ColumnFacts, string>>;

const NUMBERS: (keyof ColumnFacts)[] = ['outside', 'scale', 'length', 'invalid', 'mixed'];

/** Rows of the clients, one for each column, grouped by `key` in their order */
export function groupRows<T> (rows: T[], key: (row: T) => string): Map<string, T[]> {
   const groups = new Map<string, T[]>();
   for (const row of rows) groups.set(key(row), [...groups.get(key(row)) ?? [], row]);
   return groups;
}

/** The foreign keys of a table, each with all of its columns */
export const groupForeignKeys = (rows: antares.TableForeign[], schema: string): ModelForeign[] =>
   [...groupRows(rows, row => String(row.constraintName))].map(([name, group]) => ({
      name,
      columns: group.map(({ field }) => field),
      refSchema: group[0].refSchema || schema,
      refTable: group[0].refTable,
      refColumns: group.map(({ refField }) => refField),
      onUpdate: group[0].onUpdate,
      onDelete: group[0].onDelete
   }));

/**
 * Tables of an engine for a copy to another one: their structure in the common model, what the rows have to tell before
 * the conversion, and how each value is read. Every engine extends it (engines/<engine>/<Engine>SchemaReader.ts).
 */
export abstract class SchemaReader<C extends DatabaseClient = DatabaseClient> {
   protected readonly _client: C;

   constructor (client: C) {
      this._client = client;
   }

   protected _id (name: string) {
      return this._client.dialect.quoteIdentifier(name);
   }

   protected _str (value: string) {
      return this._client.dialect.quoteString(value);
   }

   protected _ref ({ schema, table }: TableRef) {
      return `${this._id(schema)}.${this._id(table)}`;
   }

   protected async _rows<T> (sql: string, args: antares.QueryParams = {}): Promise<T[]> {
      return (await this._client.raw<antares.QueryResult<T>>(sql, { split: false, ...args })).rows;
   }

   // Structure

   /** Partitions to read with their table, by partition */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected async _partitions (_schema: string): Promise<Record<string, string>> {
      return {};
   }

   protected async _fields (ref: TableRef): Promise<SourceField[]> {
      return await this._client.getTableColumns(ref) as SourceField[];
   }

   /** Why an index is not made only of columns, if so */
   protected _skippedType (rows: IndexRow[]): string | undefined {
      return rows.some(({ column }) => !column) ? 'expression' : undefined;
   }

   protected async _indexRows (ref: TableRef): Promise<IndexRow[]> {
      return await this._client.getTableIndexes(ref) as IndexRow[];
   }

   private async _indexes (ref: TableRef): Promise<{ indexes: ModelIndex[]; skippedIndexes: SkippedIndex[] }> {
      const indexes: ModelIndex[] = [];
      const skippedIndexes: SkippedIndex[] = [];
      for (const [name, rows] of groupRows(await this._indexRows(ref), row => row.name)) {
         const [{ type, where }] = rows;
         if (type === 'FOREIGN KEY') continue; // Made by Firebird for each of them
         const skipped = this._skippedType(rows);
         if (skipped) skippedIndexes.push({ name, type: skipped });
         else indexes.push({ name, type: type as ModelIndex['type'], columns: rows.map(({ column }) => column), ...(where ? { where } : {}) });
      }
      return { indexes, skippedIndexes };
   }

   /** Names of the checks written by the user */
   protected async _checks (ref: TableRef): Promise<string[]> {
      return hasCapability(this._client, 'tableCheck') ? (await this._client.getTableChecks(ref) || []).map(({ name }) => name) : [];
   }

   /** The policies of the table are in use */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected async _hasRowSecurity (_ref: TableRef): Promise<boolean> {
      return false;
   }

   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected async _tableKind (_ref: TableRef): Promise<ModelTable['kind']> {
      return undefined;
   }

   private async _table (ref: TableRef, comment?: string): Promise<ModelTable> {
      const fields = await this._fields(ref);
      const kind = await this._tableKind(ref);
      return {
         name: ref.table,
         ...(comment ? { comment } : {}),
         columns: fields.map(field => columnModel(this._client._client, field)),
         ...await this._indexes(ref),
         foreigns: groupForeignKeys(await this._client.getKeyUsage(ref) as antares.TableForeign[], ref.schema),
         checks: await this._checks(ref),
         ...(await this._hasRowSecurity(ref) ? { hasRowSecurity: true } : {}),
         ...(kind ? { kind } : {})
      };
   }

   /** What of a schema the copy leaves out: only the tables have a conversion */
   private _skippedObjects (structure: StructureRow, tables: string[]): SkippedObject[] {
      const list = (type: string, objects: { name: string }[] | undefined) => (objects ?? []).map(({ name }) => ({ type, name }));
      return [
         ...list('view', structure.tables.filter(({ type }) => type !== 'table')),
         ...list('trigger', (structure.triggers ?? []).filter(({ table }) => !table || tables.includes(table))),
         ...list('function', [...structure.functions ?? [], ...structure.triggerFunctions ?? []]),
         ...list('procedure', structure.procedures),
         ...list('scheduler', structure.schedulers)
      ];
   }

   /** Tables of a schema, in the order of `names`. `onTable`: before each of them */
   async readSchema (schema: string, names: string[], onTable?: (table: string) => void): Promise<ModelSchema> {
      const structure = (await this._client.getStructure(new Set([schema])) as StructureRow[]).find(({ name }) => name === schema);
      if (!structure) throw new Error(`"${schema}" doesn't exist`);

      const partitions = await this._partitions(schema);
      const rootOf = (table: string): string => partitions[table] ? rootOf(partitions[table]) : table;
      const tables: ModelTable[] = [];
      for (const name of names) {
         const info = structure.tables.find(table => table.name === name && table.type === 'table');
         if (!info) throw new Error(`Table "${name}" doesn't exist anymore`);
         if (rootOf(name) !== name && names.includes(rootOf(name))) continue;
         onTable?.(name);

         const table = await this._table({ schema, table: name }, info.comment);
         const merged = Object.keys(partitions).filter(partition => rootOf(partition) === name);
         tables.push(merged.length ? { ...table, partitions: merged } : table);
      }
      return { client: this._client._client, name: schema, tables, skippedObjects: this._skippedObjects(structure, names) };
   }

   /** Names of indexes, constraints and tables of a schema a new object can't have */
   abstract getTakenNames (schema: string): Promise<TakenName[]>;

   // Rows

   /** SQL that reads a column without losing anything, as `readValue()` expects it */
   abstract select (column: ModelColumn): string;

   /** A value read by `select()` */
   value (column: ModelColumn, raw: unknown): CopyValue {
      return readValue(column.kind, raw, column.isFixed);
   }

   /** SQL of the number of characters (or bytes) of a value */
   protected _length (value: string, isBinary: boolean): string {
      return isBinary ? `OCTET_LENGTH(${value})` : `CHAR_LENGTH(${value})`;
   }

   protected _asText (value: string): string {
      return `CAST(${value} AS VARCHAR(100))`;
   }

   /** Condition on the values the other engines don't have */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _invalid (_column: ModelColumn, _name: string): string {
      return '1 = 0';
   }

   /** Condition on the values that are not of the declared type */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _mixed (_column: ModelColumn, _name: string): string {
      return '1 = 0';
   }

   /** SQL of the digits after the point of a number, where they are not declared */
   protected _scale (name: string): string {
      return `scale(${name})`;
   }

   /** A finite number, NULL for the others */
   protected _finite (_column: ModelColumn, name: string): string {
      return name;
   }

   /** Aggregates that answer a check */
   protected _measure (check: ColumnCheck, column: ModelColumn): Measure {
      const name = this._id(column.name);
      const count = (condition: string) => `SUM(CASE WHEN ${condition} THEN 1 ELSE 0 END)`;
      switch (check) {
         case 'boolean': return { outside: count(`${name} NOT IN (0, 1)`) };
         case 'invalid': return { invalid: count(this._invalid(column, name)) };
         case 'mixed': return { mixed: count(this._mixed(column, name)) };
         case 'length': return { length: `MAX(${this._length(column.kind === 'other' ? this.select(column) : name, column.kind === 'binary')})` };
         case 'digits': {
            const value = this._finite(column, name);
            return {
               maxAbs: this._asText(`MAX(ABS(${value}))`),
               ...(column.precision || column.kind === 'integer' ? {} : { scale: `MAX(${this._scale(value)})` })
            };
         }
      }
   }

   /** Source of the rows of a table, with the ones of its partitions */
   protected _from (ref: TableRef & { isPartitioned?: boolean }) {
      return this._ref(ref);
   }

   async countRows (ref: TableRef & { isPartitioned?: boolean }): Promise<number> {
      const [{ total }] = await this._rows<{ total: unknown }>(`SELECT COUNT(*) AS ${this._id('total')} FROM ${this._from(ref)}`);
      return Number(total);
   }

   /** The answers for a table, with one reading of its rows. On the connection of `tabUid`, to be cancelled */
   async measure (ref: TableRef, columns: ModelColumn[], checks: Record<string, ColumnCheck[]>, tabUid?: string): Promise<Record<string, ColumnFacts>> {
      const wanted = columns.filter(({ name }) => checks[name]?.length).map(column => ({
         column,
         measures: Object.entries(Object.assign({}, ...checks[column.name].map(check => this._measure(check, column)))) as [keyof ColumnFacts, string][]
      }));
      const aliases = wanted.flatMap(({ measures }, i) => measures.map(([fact, sql]) => `${sql} AS ${this._id(`${i}_${fact}`)}`));
      if (!aliases.length) return {};

      const [row] = await this._rows<Record<string, unknown>>(`SELECT ${aliases.join(', ')} FROM ${this._from(ref)}`, { tabUid });
      return Object.fromEntries(wanted.map(({ column, measures }, i) => [
         column.name,
         Object.fromEntries(measures.map(([fact]) => {
            const value = row[`${i}_${fact}`];
            const isNumber = NUMBERS.includes(fact);
            // Without rows the counts are NULL too
            if (value === null || value === undefined) return [fact, fact === 'scale' || fact === 'length' || !isNumber ? null : 0];
            return [fact, isNumber ? Number(value) : String(value).trim()];
         }))
      ]));
   }
}
