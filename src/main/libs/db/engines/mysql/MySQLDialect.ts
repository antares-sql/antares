import { isJsonText } from 'common/libs/exactJson';
import { literalsOf } from 'common/libs/sqlLiterals';

import { ColumnRef, QueryDialect } from '../../core/QueryDialect';

/** MySQL */
export class MySQLDialect extends QueryDialect {
   readonly literals = literalsOf('mysql');

   protected readonly refusesInvalidNumbers = false; // Without the strict mode

   quoteIdentifier (name: string) {
      return `\`${name.replaceAll('`', '``')}\``;
   }

   /** A FLOAT is read with six digits, that as a DOUBLE are another number: compared as they are read */
   typedEquals (value: string | number | bigint | Buffer, { name, type }: ColumnRef) {
      return type === 'FLOAT' && typeof value === 'number'
         ? `IS NOT NULL AND CONCAT(${this.quoteIdentifier(name)}) + 0e0 ${this.numberEquals(value)}`
         : null;
   }

   /** A spatial value is read as a text, but it's equal only to its bytes. The column can also be a text */
   protected _spatialEquals (value: string, column?: ColumnRef) {
      const [text, bytes] = [this.quoteString(value), this.literals.spatial(value)];
      return column && bytes !== text ? `IS NOT NULL AND HEX(${this.quoteIdentifier(column.name)}) IN (HEX(${text}), HEX(${bytes}))` : null;
   }

   /** A JSON column is never equal to a text: compared as the text of the server, by bytes. The column can also be a text */
   textEquals (value: string, column?: ColumnRef) {
      const spatial = this._spatialEquals(value, column);
      if (spatial) return spatial;
      return column && isJsonText(value)
         ? `IS NOT NULL AND CAST(${this.quoteIdentifier(column.name)} AS CHAR) = CAST(${this.quoteString(value)} AS BINARY)`
         : super.textEquals(value);
   }

   jsonEquals (value: unknown) {
      return ` = CAST(${this.quoteString(JSON.stringify(value))} AS JSON)`;
   }
}

/** MariaDB: JSON is an alias of LONGTEXT, compared as a string */
export class MariaDBDialect extends MySQLDialect {
   readonly literals = literalsOf('maria');

   textEquals (value: string, column?: ColumnRef) {
      return this._spatialEquals(value, column) ?? `= ${this.quoteString(value)}`;
   }

   jsonEquals (value: unknown) {
      return ` = ${this.quoteString(JSON.stringify(value))}`;
   }
}
