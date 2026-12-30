import { literalsOf } from 'common/libs/sqlLiterals';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

export class SQLiteDialect extends QueryDialect {
   readonly literals = literalsOf('sqlite');

   quoteIdentifier (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   /** An integer literal is compared digit by digit: past 2^53 a number is a REAL, the integers are read as text */
   numberEquals (value: number | bigint) {
      return Number.isInteger(value) && !Number.isSafeInteger(value) && !String(value).includes('e') ? `= ${value}.0` : super.numberEquals(value);
   }

   /** An infinity is read as `9e999`: a column without a type of numbers would compare it as a text */
   textEquals (value: string, column?: ColumnRef) {
      return column && /^-?9e999$/.test(value)
         ? `IN (${this.quoteString(value)}, CASE typeof(${this.quoteIdentifier(column.name)}) WHEN 'real' THEN ${value} END)`
         : super.textEquals(value);
   }

   // No LEFT function
   leftText (expression: string, length: number) {
      return `SUBSTR(${expression}, 1, ${length})`;
   }

   protected whereClauses (clauses: string[]) {
      return clauses.map(clause => clause.replace(/= null$/i, 'IS NULL'));
   }
}
