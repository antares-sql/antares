import { ModelColumn, TakenName } from 'common/interfaces/conversion';

import type { MySQLClient } from '../../../clients/MySQLClient';
import { TableRef } from '../../core/contracts';
import { IndexRow, SchemaReader } from '../../core/SchemaReader';

const SPATIAL = ['POINT', 'LINESTRING', 'POLYGON', 'GEOMETRY', 'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON', 'GEOMCOLLECTION', 'GEOMETRYCOLLECTION'];

/** Its values are read by the connection of the export: UTC, dates as text, exact numbers */
export class MySQLSchemaReader extends SchemaReader<MySQLClient> {
   protected async _indexRows (ref: TableRef): Promise<IndexRow[]> {
      const rows = await this._rows<Record<string, unknown>>(`SHOW INDEXES FROM ${this._id(ref.table)} FROM ${this._id(ref.schema)}`);
      return rows.map(row => {
         const isUnique = !Number(row.Non_unique);
         return {
            name: String(row.Key_name),
            column: row.Column_name as string | null,
            type: row.Key_name === 'PRIMARY' ? 'PRIMARY' : isUnique ? 'UNIQUE' : 'INDEX',
            // Unique for the first characters of a text: another rule elsewhere
            indexType: isUnique && row.Sub_part ? 'prefix' : row.Index_type as string
         };
      });
   }

   protected _skippedType (rows: IndexRow[]) {
      const special = rows.find(({ indexType }) => ['FULLTEXT', 'SPATIAL', 'VECTOR', 'prefix'].includes(indexType));
      return special?.indexType ?? super._skippedType(rows);
   }

   async getTakenNames (schema: string): Promise<TakenName[]> {
      const rows = await this._rows<{ name: string; tab: string }>(`
         SELECT CONSTRAINT_NAME AS name, TABLE_NAME AS tab FROM information_schema.TABLE_CONSTRAINTS
         WHERE CONSTRAINT_SCHEMA = ${this._str(schema)} AND CONSTRAINT_TYPE IN ('FOREIGN KEY', 'CHECK')
      `);
      return rows.map(({ name, tab }) => ({ name, table: tab }));
   }

   select ({ name, kind, baseType, length }: ModelColumn) {
      const column = this._id(name);
      if (kind === 'float') return `${column} + 0e0`; // Shown with 6 digits otherwise
      if (kind !== 'other') return column;
      if (SPATIAL.includes(baseType)) return `ST_AsText(${column})`;
      if (baseType === 'BIT') return `LPAD(BIN(${column} + 0), ${length ?? 1}, '0')`;
      if (baseType === 'VECTOR') return this._client._client === 'maria' ? `VEC_ToText(${column})` : `VECTOR_TO_STRING(${column})`;
      return `CAST(${column} AS CHAR)`;
   }

   protected _asText (value: string) {
      return `CAST(${value} AS CHAR)`;
   }

   protected _invalid ({ kind }: ModelColumn, name: string) {
      if (kind === 'enum') return `${name} + 0 = 0`; // What was not in the list, saved as an empty text
      if (kind === 'time') return `${name} < '00:00:00' OR ${name} >= '24:00:00'`;
      return `${name} IS NOT NULL AND (YEAR(${name}) = 0 OR MONTH(${name}) = 0 OR DAYOFMONTH(${name}) = 0)`;
   }
}
