import * as antares from 'common/interfaces/antares';
import { isJsonText, isValidJson } from 'common/libs/exactJson';
import { pgArrayText } from 'common/libs/pgArrays';
import { literalsOf } from 'common/libs/sqlLiterals';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

/** Numbers in brackets, as the server writes points, circles, boxes, paths, polygons, lines, segments and their arrays (and ranges) */
const GEOMETRY_TEXT = /^[([<{][-+\d.,;e()[\]<>{}"InfityNa]*[)\]>}]$/;

export class PostgreSQLDialect extends QueryDialect {
   readonly literals = literalsOf('pg');
   readonly limitsChanges = false;

   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   /** A REAL is not equal to its digits as a DOUBLE, JSON and XML have no = */
   typedEquals (value: string | number | bigint | Buffer, { type }: ColumnRef) {
      if (type === 'REAL') return `= ${this.quoteString(String(value))}::real`;
      return ['JSON', 'XML'].includes(type) ? `::text = ${this.quoteString(String(value))}` : null;
   }

   /** The = of boxes and circles compares their areas, the one of paths the number of points, points and polygons have none: as text */
   textEquals (value: string, column?: ColumnRef) {
      if (GEOMETRY_TEXT.test(value)) return `::text = ${this.quoteString(value)}`;
      // JSON has no =. The column can also be a text: format() gives it as it is, a cast would take away the last spaces of a CHAR
      if (column && isJsonText(value)) return `IS NOT NULL AND pg_catalog.format('%s', ${this.quoteIdentifier(column.name)}) = ${this.quoteString(value)}`;
      return super.textEquals(value);
   }

   /** By value: the text of the server can have other spaces, or 1.50 where JavaScript reads 1.5 */
   jsonEquals (value: unknown) {
      return `::jsonb = ${this.quoteString(JSON.stringify(value))}::jsonb`;
   }

   /**
    * An array type is compared as text with the array that the server makes with the type of the column, which is not known
    * here: with `=` '1 mon' is the same as '30 days'. JSON is compared by value, as in jsonEquals
    */
   arrayEquals (value: unknown[], { schema, table, name }: ColumnRef) {
      const column = this.quoteIdentifier(name);
      const record = `json_populate_record(NULL::${this.quoteIdentifier(schema)}.${this.quoteIdentifier(table)}, ${this.quoteString(JSON.stringify({ [name]: value }))})`;
      // The elements of json[] and jsonb[] are texts too, that the record would take for JSON texts
      const elements = value.flat(Infinity).filter(element => element !== null);
      const jsons = elements.length && elements.every(element => typeof element === 'string' && isValidJson(element))
         ? `, ${this.quoteString(pgArrayText(value))}::json[]::text`
         : '';
      return `::text IN ((SELECT (${record}).${column}::text), ${this._sameJson(value, name)}${jsons})`;
   }

   /** The text of the column if its value is the same JSON, for a column that can also be of another type */
   private _sameJson (value: unknown, name: string) {
      const column = this.quoteIdentifier(name);
      return `CASE WHEN to_jsonb(${column}) = ${this.quoteString(JSON.stringify(value))}::jsonb THEN ${column}::text END`;
   }

   // PostgreSQL has no LIMIT/OFFSET on UPDATE/DELETE
   protected limitRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.limit ? `LIMIT ${query.limit} ` : '';
   }

   protected offsetRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.offset ? `OFFSET ${query.offset} ` : '';
   }
}
