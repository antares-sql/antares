import { quoteWithNul } from 'common/libs/quoteWithNul';

import { QueryDialect } from '../../core/QueryDialect';

export class SQLiteDialect extends QueryDialect {
   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   quoteString (value: string) {
      return quoteWithNul(value, 'char(0)');
   }

   // No boolean type: stored as 0/1
   booleanLiteral (value: string | boolean) {
      return String(Number(value === 'true' || value === true));
   }

   // No LEFT function
   leftText (expression: string, length: number) {
      return `SUBSTR(${expression}, 1, ${length})`;
   }

   protected whereClauses (clauses: string[]) {
      return clauses.map(clause => clause.replace(/= null$/i, 'IS NULL'));
   }
}
