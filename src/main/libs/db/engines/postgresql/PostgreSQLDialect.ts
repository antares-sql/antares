import * as antares from 'common/interfaces/antares';
import { pgArrayText } from 'common/libs/pgArrays';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

/** Numbers in brackets, as the server writes boxes, paths, polygons, lines, segments and their arrays (and ranges) */
const GEOMETRY_TEXT = /^[([<{][-+\d.,;e()[\]<>{}"InfityNa]*[)\]>}]$/;

/** Text of a point or a circle, that the driver reads as { x, y } and { x, y, radius }. A JSON column can have the same objects */
function geometryText (value: unknown): string | null {
   const keys = value && typeof value === 'object' ? Object.keys(value).join() : '';
   if (keys !== 'x,y' && keys !== 'x,y,radius') return null;

   const { x, y, radius } = value as Record<string, unknown>;
   // NaN and Infinity are sent by the window as text
   if (![x, y, radius ?? 0].every(number => typeof number === 'number' || ['NaN', 'Infinity', '-Infinity'].includes(number as string))) return null;

   return keys === 'x,y' ? `(${x},${y})` : `<(${x},${y}),${radius}>`;
}

export class PostgreSQLDialect extends QueryDialect {
   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   blobLiteral (data: Buffer) {
      return `decode('${data.toString('hex')}', 'hex')`;
   }

   /** The = of boxes compares their areas, the one of paths the number of points, and polygons have none: as text */
   textEquals (value: string) {
      return GEOMETRY_TEXT.test(value) ? `::text = ${this.quoteString(value)}` : super.textEquals(value);
   }

   /** By value: the text of the server can have other spaces, or 1.50 where JavaScript reads 1.5 */
   jsonEquals (value: unknown, column?: ColumnRef) {
      const geometry = geometryText(value);
      if (geometry && column) {
         // As text: points have no =, and the one of circles compares their areas
         const type = geometry.startsWith('<') ? 'circle' : 'point';
         return `::text IN (${this.quoteString(geometry)}::${type}::text, ${this._sameJson(value, column.name)})`;
      }
      return `::jsonb = ${this.quoteString(JSON.stringify(value))}::jsonb`;
   }

   /**
    * An array type is compared as text with the array that the server makes with the type of the column, which is not known
    * here: with `=` '1 mon' is the same as '30 days'. JSON is compared by value, as in jsonEquals
    */
   arrayEquals (value: unknown[], { schema, table, name }: ColumnRef) {
      const points = value.map(geometryText);
      if (points.some(Boolean) && points.every((point, i) => point?.startsWith('(') || value[i] === null))
         return `::text IN (${this.quoteString(pgArrayText(points))}::point[]::text, ${this._sameJson(value, name)})`;

      const column = this.quoteIdentifier(name);
      const record = `json_populate_record(NULL::${this.quoteIdentifier(schema)}.${this.quoteIdentifier(table)}, ${this.quoteString(JSON.stringify({ [name]: value }))})`;
      return `::text IN ((SELECT (${record}).${column}::text), ${this._sameJson(value, name)})`;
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
