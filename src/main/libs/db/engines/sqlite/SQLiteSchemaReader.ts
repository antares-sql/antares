import { ModelColumn, TakenName } from 'common/interfaces/conversion';
import { removeComments } from 'common/libs/sqlScanner';

import type { SQLiteClient } from '../../../clients/SQLiteClient';
import { TableRef } from '../../core/contracts';
import { SchemaReader } from '../../core/SchemaReader';

const DATE = '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]';
const TIME = '[0-2][0-9]:[0-5][0-9]';

/** Any value can be in any column: the type of each one is checked, and the values are read as they are */
export class SQLiteSchemaReader extends SchemaReader<SQLiteClient> {
   protected async _checks ({ schema, table }: TableRef) {
      const [definition] = await this._rows<{ sql: string }>(`SELECT sql FROM ${this._id(schema)}.sqlite_master WHERE type = 'table' AND name = ${this._str(table)}`);
      const checks = removeComments(definition?.sql ?? '', 'sqlite').matchAll(/(?:\bCONSTRAINT\s+("(?:[^"]|"")+"|`[^`]+`|\[[^\]]+\]|\w+)\s+)?\bCHECK\s*\(/gi);
      return [...checks].map(([, name]) => name ? name.replace(/^["`[]|["`\]]$/g, '') : 'CHECK');
   }

   async getTakenNames (schema: string): Promise<TakenName[]> {
      const rows = await this._rows<{ name: string; type: string; tab: string }>(`SELECT name, type, tbl_name AS tab FROM ${this._id(schema)}.sqlite_master`);
      return rows.map(({ name, type, tab }) => ({ name, ...(type === 'index' ? { table: tab } : {}) }));
   }

   select ({ name }: ModelColumn) {
      return this._id(name);
   }

   protected _asText (value: string) {
      return `CAST(${value} AS TEXT)`;
   }

   protected _length (value: string) {
      return `LENGTH(${value})`;
   }

   protected _mixed ({ kind, precision, scale }: ModelColumn, name: string) {
      const isNot = (...types: string[]) => `typeof(${name}) NOT IN (${['null', ...types].map(type => `'${type}'`).join(', ')})`;
      switch (kind) {
         case 'integer': return isNot('integer');
         case 'boolean': return `${name} IS NOT NULL AND (${isNot('integer')} OR ${name} NOT IN (0, 1))`;
         case 'float': return isNot('integer', 'real');
         // The digits of a calculation (0.1 + 0.2) are not the ones of the number
         case 'decimal': return `${isNot('integer', 'real')} OR ABS(${name} - ROUND(${name}, ${scale})) > 1e-9 * MAX(1, ABS(${name})) OR ABS(${name}) >= 1e${precision - scale}`;
         case 'binary': return isNot('blob');
         case 'json': return `${name} IS NOT NULL AND (typeof(${name}) <> 'text' OR NOT json_valid(${name}))`;
         case 'date': return `${name} IS NOT NULL AND (typeof(${name}) <> 'text' OR date(${name}) IS NOT substr(${name}, 1, 10) OR substr(${name}, 11) NOT IN ('', ' 00:00:00', 'T00:00:00', ' 00:00:00.000', 'T00:00:00.000'))`;
         case 'time': return `${name} IS NOT NULL AND (typeof(${name}) <> 'text' OR time(${name}) IS NULL OR ${name} NOT GLOB '${TIME}*' OR ${name} GLOB '*[Z+-]*')`;
         case 'timestamp': return `${name} IS NOT NULL AND (typeof(${name}) <> 'text' OR datetime(${name}) IS NULL OR date(${name}) IS NOT substr(${name}, 1, 10)` +
            ` OR (${name} NOT GLOB '${DATE}' AND ${name} NOT GLOB '${DATE}[ T]${TIME}*') OR substr(${name}, 11) GLOB '*[Z+-]*')`;
         default: return isNot('text', 'integer', 'real');
      }
   }
}
