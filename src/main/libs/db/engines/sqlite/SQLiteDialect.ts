import { quoteWithNul } from 'common/libs/quoteWithNul';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

const INFINITY = /^([+-]?)inf(?:inity)?$/i;

export class SQLiteDialect extends QueryDialect {
   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   quoteString (value: string) {
      return quoteWithNul(value, 'char(0)');
   }

   /** The infinities have no name: quoted they would be texts, as anything else that is not a number */
   numberTextLiteral (value: string) {
      const infinity = INFINITY.exec(value.trim());
      return infinity ? `${infinity[1]}9e999` : this.quoteString(value);
   }

   /** An infinity comes from the window as text: the column can have the number or the text */
   textEquals (value: string, column?: ColumnRef) {
      return column && /^-?Infinity$/.test(value)
         ? `IN (${this.quoteString(value)}, CASE typeof(${this.quoteIdentifier(column.name)}) WHEN 'real' THEN ${this.numberTextLiteral(value)} END)`
         : super.textEquals(value);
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
