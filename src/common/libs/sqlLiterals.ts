/**
 * The only place that writes a value as SQL: cells and rows saved, files imported, rows exported and copied, dumps,
 * copies to another engine. One class for each engine, without state: the window uses them as they are (`literalsOf()`),
 * main through the dialect of the client (`client.dialect.literals`).
 */
import { BINARY, BIT, BLOB, DATE, DATETIME, DOUBLE, FLOAT, LONG_TEXT, NUMBER, SPATIAL, STRUCTURED_TEXT, VECTOR } from 'common/fieldTypes';
import { ClientCode } from 'common/interfaces/antares';
import { binaryValue } from 'common/libs/binaryValue';
import { bitText } from 'common/libs/bitText';
import { dateTimePattern, formatDateTime, fractionDigits, isValidDateTime } from 'common/libs/dates';
import { doubleLiteral } from 'common/libs/exactDouble';
import { pgArrayText } from 'common/libs/pgArrays';
import { quoteWithNul } from 'common/libs/quoteWithNul';
import { mysqlSpatialBytes, splitSpatialText } from 'common/libs/spatial';

/** A number as every engine reads it, without quotes */
export const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** What is known of the column of a value read from a result */
export interface LiteralField {
   type: string;
   datePrecision?: number;
   isArray?: boolean;
}

/** GEOGRAPHY has no map in the grid: SPATIAL are the types that open it */
export const isSpatialType = (type: string) => SPATIAL.includes(type) || type === 'GEOGRAPHY';

export class SqlLiterals {
   /** The engine rounds the digits it reads for a double: see exactDouble() */
   readonly roundsDoubles: boolean = false;

   /** A text (standard SQL: single quotes, quotes doubled, backslashes as they are) */
   string (value: string): string {
      return `'${value.replaceAll('\'', '\'\'')}'`;
   }

   /** A text of a column without a length, that can be longer than a literal */
   longText (value: string): string {
      return this.string(value);
   }

   /** Date and time as text, for a column of the given type */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   dateTime (value: string, _type?: string): string {
      return this.string(value);
   }

   /** Digits for an approximate column */
   double (text: string): string {
      return doubleLiteral(text, this.roundsDoubles);
   }

   /** A value read from a numeric column, with its digits. Not everything is a number there ('$1.50', NaN, the texts of SQLite): the rest is quoted */
   number (value: string, type?: string): string {
      if (!PLAIN_NUMBER.test(value)) return this.string(value);
      return DOUBLE.includes(type?.toUpperCase()) ? this.double(value) : value;
   }

   /** What a user or a file gives for a numeric column and is not a plain number: NaN, Infinity, an amount with its currency */
   numberText (value: string): string {
      return this.string(value);
   }

   /** Bytes. `isLong`: of a column without a length, that can have more than a literal */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   blob (data: Buffer, _isLong = false): string {
      return `X'${data.toString('hex')}'`;
   }

   /** Bit string, e.g. 0101 */
   bits (bits: string): string {
      if (!/^[01]*$/.test(bits))
         throw new Error(`Invalid bit value: ${bits}`);
      return `b'${bits}'`;
   }

   /** Boolean, also as text ('true' / 'false') */
   boolean (value: string | boolean): string {
      return String(value);
   }

   /** Vector from its text, e.g. [1,2.5,3] (converted implicitly where the engine allows it) */
   vector (text: string): string {
      return this.string(text);
   }

   /** Spatial value from its text, e.g. SRID=4326;POINT(9.19 45.46) (see common/libs/spatial.ts), for a column of the given type */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   spatial (text: string, _type?: string): string {
      return this.string(text);
   }

   /** A value by its JavaScript type alone. Texts are written as read: dates keep their format, precision and time zone */
   of (value: unknown): string {
      if (value === null || value === undefined) return 'NULL';

      switch (typeof value) {
         case 'string':
            return this.string(value);
         case 'number':
            return Number.isFinite(value) ? String(value) : this.string(String(value));
         case 'bigint':
            return String(value);
         case 'boolean':
            return this.boolean(value);
      }

      if (value instanceof Uint8Array) return this.blob(binaryValue(value));
      if (value instanceof Date) return this.dateTime(formatDateTime(value, 'YYYY-MM-DD HH:mm:ss.SSS'));
      return this.string(JSON.stringify(value));
   }

   /** A value read from a column, to write it in one of the same type */
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   ofColumn (value: any, field: LiteralField): string {
      if (value === null || value === undefined) return 'NULL';
      const type = field.type?.toUpperCase();

      if ([...DATE, ...DATETIME].includes(type)) {
         if (typeof value === 'number') return String(value); // Numeric SQLite dates (Julian day, Unix time), not milliseconds
         // The text of the database is written as it is: in SQLite a DATE can have a time, and any of them an offset
         if (typeof value === 'string' || !isValidDateTime(value)) return this.dateTime(String(value), type);
         // Not every driver tells the precision of a column: without it, the value keeps the digits it has
         return this.dateTime(formatDateTime(value, DATE.includes(type) ? 'YYYY-MM-DD' : dateTimePattern(field.datePrecision ?? fractionDigits(value))), type);
      }

      // The export of all the rows has only the type of the result, that doesn't tell the arrays
      if (field.isArray || (Array.isArray(value) && !STRUCTURED_TEXT.includes(type)))
         return this.string(Array.isArray(value) ? pgArrayText(value) : String(value));

      if (BIT.includes(type))
         return ['number', 'boolean'].includes(typeof value) ? String(Number(value)) : this.bits(bitText(value)); // SQL Server: 0/1

      // Also of the types whose name doesn't tell they are bytes
      const bytes = [...BLOB, ...BINARY].includes(type) ? binaryValue(value) : value instanceof Uint8Array ? binaryValue(value) : null;
      if (bytes) return this.blob(bytes, BLOB.includes(type));

      if ([...NUMBER, ...FLOAT].includes(type)) return this.number(String(value), type);
      if (isSpatialType(type) && typeof value === 'string') return this.spatial(value, type);
      if (VECTOR.includes(type)) return this.vector(String(value));

      switch (typeof value) {
         case 'string':
            return LONG_TEXT.includes(type) ? this.longText(value) : this.string(value);
         case 'boolean':
            return STRUCTURED_TEXT.includes(type) ? this.string(String(value)) : this.boolean(value);
         case 'number':
         case 'bigint': // A JSON can be only a number. The type can have another name in the result of a query, as FLOAT8
            return STRUCTURED_TEXT.includes(type) ? this.string(String(value)) : this.number(String(value), type);
      }
      return this.string(JSON.stringify(value));
   }
}

const MYSQL_ESCAPES: Record<string, string> = {
   '\0': '\\0',
   '\b': '\\b',
   '\t': '\\t',
   '\n': '\\n',
   '\r': '\\r',
   '\x1a': '\\Z',
   '\'': '\\\'',
   '\\': '\\\\'
};

class MySQLLiterals extends SqlLiterals {
   /** Backslash is an escape character. Never in double quotes: with ANSI_QUOTES they are names */
   string (value: string) {
      // eslint-disable-next-line no-control-regex
      return `'${value.replace(/[\0\b\t\n\r\x1a'\\]/g, char => MYSQL_ESCAPES[char])}'`;
   }

   blob (data: Buffer) {
      return data.length ? `0x${data.toString('hex')}` : '\'\'';
   }

   /** Its bytes: the functions of each version read a text, and the order of its axes, in their own way */
   spatial (text: string) {
      const parts = splitSpatialText(text);
      const bytes = parts && mysqlSpatialBytes(parts);
      return bytes ? this.blob(bytes) : this.string(text);
   }

   vector (text: string) {
      return `STRING_TO_VECTOR(${this.string(text)})`;
   }
}

class MariaDBLiterals extends MySQLLiterals {
   vector (text: string) {
      return `VEC_FromText(${this.string(text)})`;
   }
}

/** Text of a point or a circle, that the driver reads as { x, y } and { x, y, radius }. A JSON column can have the same objects */
export function pgGeometryText (value: unknown): string | null {
   const keys = value && typeof value === 'object' ? Object.keys(value).join() : '';
   if (keys !== 'x,y' && keys !== 'x,y,radius') return null;

   const { x, y, radius } = value as Record<string, unknown>;
   // NaN and Infinity are read as text
   if (![x, y, radius ?? 0].every(number => typeof number === 'number' || ['NaN', 'Infinity', '-Infinity'].includes(number as string))) return null;

   return keys === 'x,y' ? `(${x},${y})` : `<(${x},${y}),${radius}>`;
}

/** Points of an array, that have objects as elements */
const withGeometryTexts = (values: unknown[]): unknown[] => values.map(value => Array.isArray(value) ? withGeometryTexts(value) : pgGeometryText(value) ?? value);

class PostgreSQLLiterals extends SqlLiterals {
   blob (data: Buffer) {
      return `decode('${data.toString('hex')}', 'hex')`;
   }

   ofColumn (value: unknown, field: LiteralField) {
      if (STRUCTURED_TEXT.includes(field.type?.toUpperCase()) && !field.isArray) return super.ofColumn(value, field);
      // Circles are not among the spatial types
      return super.ofColumn(Array.isArray(value) ? withGeometryTexts(value) : pgGeometryText(value) ?? value, field);
   }
}

const INFINITY = /^([+-]?)inf(?:inity)?$/i;

class SQLiteLiterals extends SqlLiterals {
   string (value: string) {
      return quoteWithNul(value, 'char(0)');
   }

   /** The infinities have no name: quoted they would be texts, as anything else that is not a number */
   numberText (value: string) {
      const infinity = INFINITY.exec(value.trim());
      return infinity ? `${infinity[1]}9e999` : this.string(value);
   }

   /** No boolean type: stored as 0/1. The column can also have other numbers and texts, written as they are */
   boolean (value: string | boolean) {
      const text = String(value);
      if (text === 'true' || text === 'false') return String(Number(text === 'true'));
      return PLAIN_NUMBER.test(text) ? text : this.string(text);
   }
}

class DuckDBLiterals extends SqlLiterals {
   string (value: string) {
      return quoteWithNul(value, 'chr(0)');
   }
}

/** Longest literal of Firebird, in characters or in bytes: the longer ones are made of more of them */
const FIREBIRD_CHUNK = 8000;

class FirebirdLiterals extends SqlLiterals {
   readonly roundsDoubles = true;

   /** Ten-thousandths of a second at most */
   dateTime (value: string) {
      return this.string(value.replace(/(\d{2}:\d{2}:\d{2}\.)(\d{4})\d+/, '$1$2'));
   }

   blob (data: Buffer, isLong = false) {
      if (!isLong || data.length <= FIREBIRD_CHUNK) return super.blob(data);

      const chunks = data.toString('hex').match(new RegExp(`.{1,${FIREBIRD_CHUNK * 2}}`, 'g'));
      return `CAST(X'${chunks[0]}' AS BLOB SUB_TYPE BINARY)${chunks.slice(1).map(chunk => ` || X'${chunk}'`).join('')}`;
   }

   longText (text: string) {
      if (text.length <= FIREBIRD_CHUNK) return this.string(text);

      const chunks: string[] = [];
      for (let i = 0; i < text.length;) {
         // Not between the two halves of a character
         const end = /[\uD800-\uDBFF]/.test(text[i + FIREBIRD_CHUNK - 1] ?? '') ? i + FIREBIRD_CHUNK - 1 : i + FIREBIRD_CHUNK;
         chunks.push(this.string(text.slice(i, end)));
         i = end;
      }
      return `CAST(${chunks[0]} AS BLOB SUB_TYPE TEXT)${chunks.slice(1).map(chunk => ` || ${chunk}`).join('')}`;
   }
}

class SQLServerLiterals extends SqlLiterals {
   readonly roundsDoubles = true;

   /** N'...': plain literals are converted to the database code page and lose non-Latin characters */
   string (value: string) {
      return `N'${value.replaceAll('\'', '\'\'')}'`;
   }

   /** Where the language of the session has the day before the month, 2024-05-12 is December 5 for a DATETIME: not with the T */
   dateTime (value: string, type?: string) {
      const isOld = ['DATETIME', 'SMALLDATETIME'].includes(type) && /^\d{4}-\d{2}-\d{2}$/.test(value);
      return this.string(isOld
         ? `${value}T00:00:00`
         : value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?: ?([+-]\d{2}:\d{2}))?$/, (_, date, time, offset = '') => `${date}T${time}${offset}`));
   }

   blob (data: Buffer) {
      return `0x${data.toString('hex')}`;
   }

   /** From a text alone the SRID would be the default one */
   spatial (text: string, type?: string) {
      const parts = splitSpatialText(text);
      if (!parts || !['GEOMETRY', 'GEOGRAPHY'].includes(type)) return this.string(text);
      return `${type.toLowerCase()}::STGeomFromText(${this.string(parts.wkt)}, ${parts.srid ?? (type === 'GEOGRAPHY' ? 4326 : 0)})`;
   }

   /** BIT columns hold 0/1 (the UI may send a bit string or a boolean) */
   bits (bits: string) {
      if (bits === 'true' || bits === 'false')
         return bits === 'true' ? '1' : '0';
      if (!/^[01]+$/.test(bits))
         throw new Error(`Invalid bit value: ${bits}`);
      return /1/.test(bits) ? '1' : '0';
   }

   boolean (value: string | boolean) {
      return String(value) === 'true' || String(value) === '1' ? '1' : '0';
   }
}

const literals: Record<ClientCode, SqlLiterals> = {
   mysql: new MySQLLiterals(),
   maria: new MariaDBLiterals(),
   pg: new PostgreSQLLiterals(),
   sqlite: new SQLiteLiterals(),
   firebird: new FirebirdLiterals(),
   mssql: new SQLServerLiterals(),
   duckdb: new DuckDBLiterals()
};

export const literalsOf = (client: ClientCode): SqlLiterals => literals[client];
