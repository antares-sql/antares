import { sqlEscaper } from 'common/libs/sqlUtils';

import { QueryDialect } from '../../core/QueryDialect';

/** MySQL */
export class MySQLDialect extends QueryDialect {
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

   jsonEquals (column: string, value: unknown) {
      return `${column} = CAST(${this.quoteString(JSON.stringify(value))} AS JSON)`;
   }

   vectorLiteral (text: string) {
      return `STRING_TO_VECTOR(${this.quoteString(text)})`;
   }
}

/** MariaDB: JSON is an alias of LONGTEXT, compared as a string */
export class MariaDBDialect extends MySQLDialect {
   jsonEquals (column: string, value: unknown) {
      return `${column} = ${this.quoteString(JSON.stringify(value))}`;
   }

   vectorLiteral (text: string) {
      return `VEC_FromText(${this.quoteString(text)})`;
   }
}
