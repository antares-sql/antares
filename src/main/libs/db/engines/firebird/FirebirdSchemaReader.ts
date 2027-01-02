import { isUtf8 } from 'buffer';
import { ColumnCheck, ModelColumn, ModelTable, TakenName } from 'common/interfaces/conversion';
import { SourceField } from 'common/libs/conversion/columnModel';

import type { FirebirdSQLClient } from '../../../clients/FirebirdSQLClient';
import { TableRef } from '../../core/contracts';
import { IndexRow, SchemaReader } from '../../core/SchemaReader';

/** Longest VARCHAR of UTF-8 characters */
const MAX_UTF8_LENGTH = 8191;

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

   protected async _tableKind ({ table }: TableRef): Promise<ModelTable['kind']> {
      const [row] = await this._rows<{ KIND: number | null }>(`SELECT RDB$RELATION_TYPE AS KIND FROM RDB$RELATIONS WHERE RDB$RELATION_NAME = ${this._str(table)}`);
      return ({ 2: 'external', 4: 'temporary', 5: 'temporary' } as const)[row?.KIND];
   }

   async getTakenNames (): Promise<TakenName[]> {
      const rows = await this._rows<{ NAME: string; TAB: string | null }>(`
         SELECT TRIM(RDB$RELATION_NAME) AS NAME, CAST(NULL AS VARCHAR(63)) AS TAB FROM RDB$RELATIONS WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         UNION ALL SELECT TRIM(RDB$INDEX_NAME), TRIM(RDB$RELATION_NAME) FROM RDB$INDICES WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         UNION ALL SELECT TRIM(RDB$CONSTRAINT_NAME), TRIM(RDB$RELATION_NAME) FROM RDB$RELATION_CONSTRAINTS
      `);
      return rows.map(({ NAME, TAB }) => ({ name: NAME, ...(TAB ? { table: TAB } : {}) }));
   }

   select ({ name, kind, length, hasNoCharset }: ModelColumn) {
      const column = this._id(name);
      // As bytes: the driver reads any text as UTF-8, and what is not is lost
      if (hasNoCharset) return `CAST(${column} AS ${length ? `VARCHAR(${length}) CHARACTER SET OCTETS` : 'BLOB SUB_TYPE BINARY'})`;
      // The driver rounds the exact numbers and the fractions of a second
      if (['integer', 'decimal', 'date', 'time', 'timestamp', 'other'].includes(kind)) return `CAST(${column} AS VARCHAR(100))`;
      if (kind === 'timestamptz') return `CAST(${column} AT TIME ZONE 'UTC' AS VARCHAR(100))`;
      return column;
   }

   value (column: ModelColumn, raw: unknown) {
      // Texts of a BLOB, or of a column without a character set
      if (column.kind !== 'text' || !(raw instanceof Uint8Array)) return super.value(column, raw);
      if (!isUtf8(raw)) throw new Error('The text is not valid UTF-8, and its column has no character set');
      return super.value(column, Buffer.from(raw).toString('utf8'));
   }

   async measure (ref: TableRef, columns: ModelColumn[], checks: Record<string, ColumnCheck[]>, tabUid?: string) {
      await this._checkTexts(ref, columns.filter(({ name, hasNoCharset }) => hasNoCharset && checks[name]?.includes('invalid')), tabUid);
      return await super.measure(ref, columns, checks, tabUid);
   }

   /**
    * Refuses the texts without a character set that are not UTF-8: only the user knows their encoding, and a wrong one would
    * change them. The server tells which ones, converting each of them: the rows are not sent.
    */
   private async _checkTexts (ref: TableRef, columns: ModelColumn[], tabUid?: string) {
      if (!columns.length) return;
      const isLong = ({ length }: ModelColumn) => !length || length > MAX_UTF8_LENGTH;
      const list = (item: (column: ModelColumn, i: number) => string, separator = ', ') => columns.map(item).join(separator);
      const [counts] = await this._rows<Record<string, unknown>>(`
         EXECUTE BLOCK RETURNS (${list((_, i) => `C${i} BIGINT`)}) AS
            ${list((column, i) => isLong(column)
      ? `DECLARE B${i} BLOB SUB_TYPE BINARY; DECLARE T${i} BLOB SUB_TYPE TEXT CHARACTER SET UTF8;`
      : `DECLARE B${i} VARCHAR(${column.length}) CHARACTER SET OCTETS; DECLARE T${i} VARCHAR(${column.length}) CHARACTER SET UTF8;`, '\n')}
         BEGIN
            ${list((_, i) => `C${i} = 0;`, ' ')}
            FOR SELECT ${list(column => isLong(column) ? `CAST(${this._id(column.name)} AS BLOB SUB_TYPE BINARY)` : this.select(column))}
            FROM ${this._from(ref)} INTO ${list((_, i) => `:B${i}`)} DO
            BEGIN
               ${list((_, i) => `BEGIN T${i} = B${i}; WHEN GDSCODE malformed_string DO C${i} = C${i} + 1; END`, '\n')}
            END
            SUSPEND;
         END
      `, { tabUid });

      const found = columns.map(({ name }, i) => ({ name, rows: Number(counts[`C${i}`]) })).filter(({ rows }) => rows);
      if (found.length) {
         throw new Error(`The table "${ref.table}" can't be copied to another engine: it has texts that are not UTF-8, in columns without a character set (NONE): ` +
            `${found.map(({ name, rows }) => `"${name}" (${rows} ${rows === 1 ? 'row' : 'rows'})`).join(', ')}. Move them to columns with their real character set first, or leave this table out`);
      }
   }
}
