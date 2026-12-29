import { isUtf8 } from 'buffer';
import { ModelColumn, TakenName } from 'common/interfaces/conversion';
import { SourceField } from 'common/libs/conversion/columnModel';

import type { FirebirdSQLClient } from '../../../clients/FirebirdSQLClient';
import { TableRef } from '../../core/contracts';
import { IndexRow, SchemaReader } from '../../core/SchemaReader';

export class FirebirdSchemaReader extends SchemaReader<FirebirdSQLClient> {
   protected _ref ({ table }: TableRef) {
      return this._id(table);
   }

   /** RDB$FIELD_LENGTH is in bytes: the length of a text is the one in characters */
   protected async _fields (ref: TableRef): Promise<SourceField[]> {
      const lengths = await this._rows<{ NAME: string; CHARS: number }>(`
         SELECT TRIM(r.RDB$FIELD_NAME) AS NAME, f.RDB$CHARACTER_LENGTH AS CHARS
         FROM RDB$RELATION_FIELDS r JOIN RDB$FIELDS f ON f.RDB$FIELD_NAME = r.RDB$FIELD_SOURCE
         WHERE r.RDB$RELATION_NAME = ${this._str(ref.table)} AND f.RDB$CHARACTER_LENGTH IS NOT NULL
      `);
      return (await super._fields(ref)).map(field => {
         const length = lengths.find(({ NAME }) => NAME === field.name);
         return { ...field, charset: field.charset?.trim(), ...(length ? { charLength: length.CHARS } : {}) };
      });
   }

   /** The indexes on an expression have no columns */
   protected async _indexRows (ref: TableRef): Promise<IndexRow[]> {
      const expressions = await this._rows<{ NAME: string }>(`
         SELECT TRIM(RDB$INDEX_NAME) AS NAME FROM RDB$INDICES WHERE RDB$RELATION_NAME = ${this._str(ref.table)} AND RDB$EXPRESSION_BLR IS NOT NULL
      `);
      return [...await super._indexRows(ref), ...expressions.map(({ NAME }): IndexRow => ({ name: NAME, column: null, type: 'INDEX' }))];
   }

   protected async _checks ({ table }: TableRef) {
      const rows = await this._rows<{ NAME: string }>(`
         SELECT TRIM(RDB$CONSTRAINT_NAME) AS NAME FROM RDB$RELATION_CONSTRAINTS WHERE RDB$RELATION_NAME = ${this._str(table)} AND RDB$CONSTRAINT_TYPE = 'CHECK' ORDER BY 1
      `);
      return rows.map(({ NAME }) => NAME);
   }

   async getTakenNames (): Promise<TakenName[]> {
      const rows = await this._rows<{ NAME: string; TAB: string | null }>(`
         SELECT TRIM(RDB$RELATION_NAME) AS NAME, CAST(NULL AS VARCHAR(63)) AS TAB FROM RDB$RELATIONS WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         UNION ALL SELECT TRIM(RDB$INDEX_NAME), TRIM(RDB$RELATION_NAME) FROM RDB$INDICES WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         UNION ALL SELECT TRIM(RDB$CONSTRAINT_NAME), TRIM(RDB$RELATION_NAME) FROM RDB$RELATION_CONSTRAINTS
      `);
      return rows.map(({ NAME, TAB }) => ({ name: NAME, ...(TAB ? { table: TAB } : {}) }));
   }

   select ({ name, kind }: ModelColumn) {
      const column = this._id(name);
      // The driver rounds the exact numbers and the fractions of a second
      if (['integer', 'decimal', 'date', 'time', 'timestamp', 'other'].includes(kind)) return `CAST(${column} AS VARCHAR(100))`;
      if (kind === 'timestamptz') return `CAST(${column} AT TIME ZONE 'UTC' AS VARCHAR(100))`;
      return column;
   }

   value (column: ModelColumn, raw: unknown) {
      // Texts of a BLOB, or of a column without a character set
      if (column.kind !== 'text' || !(raw instanceof Uint8Array)) return super.value(column, raw);
      if (!isUtf8(raw)) throw new Error('The text is not valid UTF-8');
      return super.value(column, Buffer.from(raw).toString('utf8'));
   }
}
