import { ModelColumn, TakenName } from 'common/interfaces/conversion';
import { SourceField } from 'common/libs/conversion/columnModel';

import type { PostgreSQLClient } from '../../../clients/PostgreSQLClient';
import { TableRef } from '../../core/contracts';
import { IndexRow, SchemaReader } from '../../core/SchemaReader';

export class PostgreSQLSchemaReader extends SchemaReader<PostgreSQLClient> {
   protected async _partitions (schema: string) {
      const rows = await this._rows<{ partition: string; parent: string }>(`
         SELECT c.relname AS partition, p.relname AS parent
         FROM pg_catalog.pg_inherits i
         JOIN pg_catalog.pg_class c ON c.oid = i.inhrelid
         JOIN pg_catalog.pg_class p ON p.oid = i.inhparent
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_catalog.pg_namespace pn ON pn.oid = p.relnamespace
         WHERE p.relkind = 'p' AND c.relkind IN ('r', 'p', 'f') AND n.nspname = ${this._str(schema)} AND pn.nspname = ${this._str(schema)}
      `);
      return Object.fromEntries(rows.map(({ partition, parent }) => [partition, parent]));
   }

   private _oid ({ schema, table }: TableRef) {
      return `(SELECT c.oid FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ${this._str(schema)} AND c.relname = ${this._str(table)})`;
   }

   /** The type under each domain, that can be made of another domain */
   protected async _fields (ref: TableRef): Promise<SourceField[]> {
      const fields = await super._fields(ref);
      const domains = await this._rows<{ name: string; type: string }>(`
         WITH RECURSIVE bases AS (
            SELECT a.attname, t.oid, t.typtype, t.typbasetype, t.typtypmod
            FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
            WHERE a.attrelid = ${this._oid(ref)} AND a.attnum > 0 AND NOT a.attisdropped AND t.typtype = 'd'
            UNION ALL
            SELECT b.attname, t.oid, t.typtype, t.typbasetype, t.typtypmod
            FROM bases b JOIN pg_catalog.pg_type t ON t.oid = b.typbasetype WHERE b.typtype = 'd'
         )
         SELECT attname AS name, pg_catalog.format_type(oid, NULL) AS type FROM bases WHERE typtype <> 'd'
      `);
      return fields.map(field => {
         const domain = domains.find(({ name }) => name === field.name);
         return domain ? { ...field, baseType: domain.type, isArray: domain.type.endsWith('[]') } : field;
      });
   }

   protected async _indexRows (ref: TableRef): Promise<IndexRow[]> {
      const rows = await this._rows<{ name: string; column: string | null; type: string; method: string; where: string | null }>(`
         SELECT i.relname AS name, a.attname AS column, am.amname AS method, pg_catalog.pg_get_expr(x.indpred, x.indrelid) AS where,
            CASE WHEN x.indisprimary THEN 'PRIMARY' WHEN x.indisunique THEN 'UNIQUE' ELSE 'INDEX' END AS type
         FROM pg_catalog.pg_index x
         JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
         JOIN pg_catalog.pg_am am ON am.oid = i.relam
         CROSS JOIN LATERAL unnest(x.indkey) WITH ORDINALITY AS k(attnum, position)
         LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.attnum AND k.attnum > 0
         WHERE x.indrelid = ${this._oid(ref)} AND k.position <= COALESCE((to_jsonb(x) ->> 'indnkeyatts')::int, x.indnatts) -- Without the INCLUDE ones
         ORDER BY i.relname, k.position
      `);
      return rows.map(({ where, method, ...row }) => ({ ...row, indexType: method, ...(where ? { where } : {}) }));
   }

   protected _skippedType (rows: IndexRow[]) {
      const [{ indexType }] = rows;
      return ['btree', 'hash'].includes(indexType) ? super._skippedType(rows) : indexType;
   }

   protected async _hasRowSecurity (ref: TableRef) {
      const [row] = await this._rows<{ enabled: boolean }>(`SELECT relrowsecurity AS enabled FROM pg_catalog.pg_class WHERE oid = ${this._oid(ref)}`);
      return !!row?.enabled;
   }

   protected async _checks (ref: TableRef) {
      const rows = await this._rows<{ name: string }>(`SELECT conname AS name FROM pg_catalog.pg_constraint WHERE contype IN ('c', 'x') AND conrelid = ${this._oid(ref)} ORDER BY conname`);
      return rows.map(({ name }) => name);
   }

   async getTakenNames (schema: string): Promise<TakenName[]> {
      const rows = await this._rows<{ name: string; tab: string | null }>(`
         SELECT c.relname AS name, t.relname AS tab
         FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         LEFT JOIN pg_catalog.pg_index i ON i.indexrelid = c.oid
         LEFT JOIN pg_catalog.pg_depend d ON c.relkind = 'S' AND d.objid = c.oid AND d.classid = 'pg_catalog.pg_class'::regclass AND d.refclassid = 'pg_catalog.pg_class'::regclass AND d.deptype IN ('a', 'i')
         LEFT JOIN pg_catalog.pg_class t ON t.oid = COALESCE(i.indrelid, d.refobjid)
         WHERE n.nspname = ${this._str(schema)}
      `);
      return rows.map(({ name, tab }) => ({ name, ...(tab ? { table: tab } : {}) }));
   }

   select ({ name, kind, baseType, isList }: ModelColumn) {
      const column = this._id(name);
      if (kind === 'binary') return column;
      if (kind === 'timestamptz') return `(${column} AT TIME ZONE 'UTC')::text`;
      if (isList) return `to_json(${column})::text`;
      if (baseType === 'MONEY') return `${column}::numeric::text`;
      return `${column}::text`;
   }

   protected _asText (value: string) {
      return `(${value})::text`;
   }

   protected _finite (column: ModelColumn, name: string) {
      if (column.baseType === 'MONEY') return `${name}::numeric`;
      return column.kind === 'decimal' ? `CASE WHEN ${this._invalid(column, name)} THEN NULL ELSE ${name} END` : name;
   }

   protected _invalid ({ kind, baseType }: ModelColumn, name: string) {
      if (kind === 'decimal' || kind === 'float') return `${name}::text IN ('NaN', 'Infinity', '-Infinity')`;
      if (kind === 'time') return `${name} = '24:00:00'`;
      // The first and the last days in any time zone
      const type = baseType.startsWith('TIMESTAMP WITH TIME') ? 'timestamptz' : baseType === 'DATE' ? 'date' : 'timestamp';
      const zone = type === 'timestamptz' ? '+00' : '';
      return `NOT isfinite(${name}) OR ${name} < '0001-01-01${type === 'date' ? '' : ` 00:00:00${zone}`}'::${type} OR ${name} >= '10000-01-01${type === 'date' ? '' : ` 00:00:00${zone}`}'::${type}`;
   }

   /** The rows of the partitions are the ones of the table, the ones of a table that inherits from it are not */
   private readonly _partitioned = new Set<string>();

   protected _from (ref: TableRef & { isPartitioned?: boolean }) {
      return `${ref.isPartitioned || this._partitioned.has(ref.table) ? '' : 'ONLY '}${this._ref(ref)}`;
   }

   async readSchema (...args: Parameters<SchemaReader['readSchema']>) {
      const schema = await super.readSchema(...args);
      for (const { name, partitions } of schema.tables) if (partitions) this._partitioned.add(name);
      return schema;
   }
}
