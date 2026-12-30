import { isJsonText } from 'common/libs/exactJson';
import { sqlEscaper } from 'common/libs/sqlUtils';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

/** MySQL */
export class MySQLDialect extends QueryDialect {
   protected readonly refusesInvalidNumbers = false; // Without the strict mode

   quoteIdentifier (name: string) {
      return `\`${name.replaceAll('`', '``')}\``;
   }

   // MySQL treats backslash as an escape character inside string literals
   quoteString (value: string) {
      return `'${sqlEscaper(value)}'`;
   }

   blobLiteral (data: Buffer) {
      return data.length ? `0x${data.toString('hex')}` : '\'\'';
   }

   /** A JSON column is never equal to a text: compared as the text of the server, by bytes. The column can also be a text */
   textEquals (value: string, column?: ColumnRef) {
      return column && isJsonText(value)
         ? `IS NOT NULL AND CAST(${this.quoteIdentifier(column.name)} AS CHAR) = CAST(${this.quoteString(value)} AS BINARY)`
         : super.textEquals(value);
   }

   jsonEquals (value: unknown) {
      return ` = CAST(${this.quoteString(JSON.stringify(value))} AS JSON)`;
   }

   vectorLiteral (text: string) {
      return `STRING_TO_VECTOR(${this.quoteString(text)})`;
   }
}

/** MariaDB: JSON is an alias of LONGTEXT, compared as a string */
export class MariaDBDialect extends MySQLDialect {
   textEquals (value: string) {
      return `= ${this.quoteString(value)}`;
   }

   jsonEquals (value: unknown) {
      return ` = ${this.quoteString(JSON.stringify(value))}`;
   }

   vectorLiteral (text: string) {
      return `VEC_FromText(${this.quoteString(text)})`;
   }
}
