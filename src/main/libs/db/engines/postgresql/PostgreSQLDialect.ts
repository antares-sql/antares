import * as antares from 'common/interfaces/antares';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

export class PostgreSQLDialect extends QueryDialect {
   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   blobLiteral (data: Buffer) {
      return `decode('${data.toString('hex')}', 'hex')`;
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
      const sameJson = `CASE WHEN to_jsonb(${column}) = ${this.quoteString(JSON.stringify(value))}::jsonb THEN ${column}::text END`;
      return `::text IN ((SELECT (${record}).${column}::text), ${sameJson})`;
   }

   // PostgreSQL has no LIMIT/OFFSET on UPDATE/DELETE
   protected limitRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.limit ? `LIMIT ${query.limit} ` : '';
   }

   protected offsetRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.offset ? `OFFSET ${query.offset} ` : '';
   }
}
