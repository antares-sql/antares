import { ModelColumn, TakenName } from 'common/interfaces/conversion';

import type { DuckDBClient } from '../../../clients/DuckDBClient';
import { TableRef } from '../../core/contracts';
import { IndexRow, SchemaReader } from '../../core/SchemaReader';

export class DuckDBSchemaReader extends SchemaReader<DuckDBClient> {
   protected _ref ({ schema, table }: TableRef) {
      return this._client.dialect.objectRef(schema, table);
   }

   protected async _indexRows (ref: TableRef): Promise<IndexRow[]> {
      const columns = (await this._client.getTableColumns(ref)).map(({ name }) => name);
      return (await this._client.getTableIndexes(ref)).map(row => ({ ...row, column: columns.includes(row.column) ? row.column : null }));
   }

   async getTakenNames (schema: string): Promise<TakenName[]> {
      const inSchema = `database_name = ${this._str(this._client.catalog)} AND schema_name = ${this._str(schema)}`;
      const rows = await this._rows<{ name: string; tab: string | null }>(`
         SELECT table_name AS name, NULL AS tab FROM duckdb_tables() WHERE ${inSchema}
         UNION ALL SELECT view_name, NULL FROM duckdb_views() WHERE ${inSchema}
         UNION ALL SELECT sequence_name, NULL FROM duckdb_sequences() WHERE ${inSchema}
         UNION ALL SELECT index_name, table_name FROM duckdb_indexes() WHERE ${inSchema}
      `);
      return rows.map(({ name, tab }) => ({ name, ...(tab ? { table: tab } : {}) }));
   }

   select ({ name, kind, isList }: ModelColumn) {
      const column = this._id(name);
      if (kind === 'binary') return column;
      // The time zones are in an extension: the microseconds don't need it
      if (kind === 'timestamptz') return `CASE WHEN ${column} IS NULL THEN NULL WHEN isfinite(${column}) THEN make_timestamp(epoch_us(${column}))::VARCHAR WHEN ${column} > TIMESTAMPTZ '2000-01-01' THEN 'infinity' ELSE '-infinity' END`;
      return isList ? `to_json(${column})::VARCHAR` : `${column}::VARCHAR`;
   }

   protected _asText (value: string) {
      return `(${value})::VARCHAR`;
   }

   protected _length (value: string, isBinary: boolean) {
      return isBinary ? `octet_length(${value})` : `length(${value})`;
   }

   /** The lowest HUGEINT has no absolute value: only the digits matter */
   protected _finite ({ kind }: ModelColumn, name: string) {
      return kind === 'integer' ? `${name}::DOUBLE` : name;
   }

   protected _invalid ({ kind, baseType }: ModelColumn, name: string) {
      if (kind === 'float') return `NOT isfinite(${name})`;
      if (kind === 'time') return `${name} = TIME '24:00:00'`;
      const type = kind === 'date' ? 'DATE' : kind === 'timestamptz' ? 'TIMESTAMPTZ' : 'TIMESTAMP';
      // They end in 2262
      if (baseType === 'TIMESTAMP_NS') return `NOT isfinite(${name})`;
      const zone = kind === 'timestamptz' ? ' 00:00:00+00' : '';
      return `NOT isfinite(${name}) OR ${name} < ${type} '0001-01-01${zone}' OR ${name} >= ${type} '10000-01-01${zone}'`;
   }
}
