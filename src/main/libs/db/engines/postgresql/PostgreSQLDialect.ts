import * as antares from 'common/interfaces/antares';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

export class PostgreSQLDialect extends QueryDialect {
   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   blobLiteral (data: Buffer) {
      return `decode('${data.toString('hex')}', 'hex')`;
   }

   jsonEquals (value: unknown) {
      return `::text IN (${this._jsonTexts(value)})`;
   }

   /**
    * The server makes the array with the type of the column, which is not known here, and it is compared as text: with `=`
    * '1 mon' is the same as '30 days', and json has no equality
    */
   arrayEquals (value: unknown[], { schema, table, name }: ColumnRef) {
      const record = `json_populate_record(NULL::${this.quoteIdentifier(schema)}.${this.quoteIdentifier(table)}, ${this.quoteString(JSON.stringify({ [name]: value }))})`;
      return `::text IN (${this._jsonTexts(value)}, (SELECT (${record}).${this.quoteIdentifier(name)}::text))`;
   }

   /** A json column keeps its text, a jsonb one has the text of the server: {"a": 1} */
   private _jsonTexts (value: unknown) {
      const json = this.quoteString(JSON.stringify(value));
      return `${json}, ${json}::jsonb::text`;
   }

   // PostgreSQL has no LIMIT/OFFSET on UPDATE/DELETE
   protected limitRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.limit ? `LIMIT ${query.limit} ` : '';
   }

   protected offsetRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.offset ? `OFFSET ${query.offset} ` : '';
   }
}
