import * as antares from 'common/interfaces/antares';
import { pgArrayText } from 'common/libs/pgArrays';

import { QueryDialect } from '../../core/QueryDialect';

export class PostgreSQLDialect extends QueryDialect {
   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   blobLiteral (data: Buffer) {
      return `decode('${data.toString('hex')}', 'hex')`;
   }

   /** The value doesn't tell if the column is json, jsonb or an array. As jsonb they are all compared by value, not by their text */
   jsonEquals (column: string, value: unknown) {
      const condition = `to_jsonb(${column}) = ${this.quoteString(JSON.stringify(value))}::jsonb`;
      const isTextArray = Array.isArray(value) && value.some(item => item !== null) && value.every(item => item === null || typeof item === 'string');
      // The rows have the elements of bigint[], numeric[] and timestamp[] as the text of the server, to_jsonb writes them in another way.
      // Not for an empty array: its text is the one of an empty JSON object
      return isTextArray
         ? `(${condition} OR ${column}::text = ${this.quoteString(pgArrayText(value))}::text[]::text)`
         : condition;
   }

   // PostgreSQL has no LIMIT/OFFSET on UPDATE/DELETE
   protected limitRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.limit ? `LIMIT ${query.limit} ` : '';
   }

   protected offsetRaw (query: antares.QueryBuilderObject, selectArray: string[]) {
      return selectArray.length && query.offset ? `OFFSET ${query.offset} ` : '';
   }
}
