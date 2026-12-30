import { BINARY, BIT, BLOB, BOOLEAN, BYTES_OR_TEXT, DATE, DATETIME, FLOAT, LONG_TEXT, NUMBER, TIME, VECTOR } from 'common/fieldTypes';
import { binaryValue, textBytes, typedBytes } from 'common/libs/binaryValue';
import { isSpatialType } from 'common/libs/sqlLiterals';

import { ColumnRef, QueryDialect } from './QueryDialect';

export interface FormattedValue {
   /** SQL literal/expression to put in the statement */
   sql: string;
   /** The stored value may differ from what the UI shows (e.g. BLOB, BIT): the UI should reload the row */
   reload: boolean;
}

export interface FormatValueOptions {
   /** Reads a file for BLOB values (the UI sends a file path). Injected to keep this function pure */
   readFile: (path: string) => Buffer;
   /** The value of a BLOB is a text typed by the user, not the path of a file */
   isText?: boolean;
   /** Bytes a binary column can hold, if known */
   size?: number;
}

/**
 * Converts a value coming from the UI (cell editing, rows insertion) into an SQL literal
 * for the given column type and engine dialect.
 */
export function formatValue (
   dialect: QueryDialect,
   type: string,
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   value: any,
   { readFile, isText, size }: FormatValueOptions
): FormattedValue {
   if (value === null || value === undefined)
      return { sql: 'NULL', reload: false };

   if ([...NUMBER, ...FLOAT].includes(type))
      return { sql: dialect.numberLiteral(String(value), type), reload: false };

   if (LONG_TEXT.includes(type))
      return { sql: dialect.literals.longText(String(value)), reload: false };

   if ([...DATE, ...DATETIME, ...TIME].includes(type))
      return { sql: dialect.literals.dateTime(String(value), type), reload: false };

   if ([...BLOB, ...BINARY].includes(type)) {
      // Of an existing foreign key, or typed: only the other ones are read from a file
      const bytes = binaryValue(value) ?? (isText || BINARY.includes(type) ? typedBytes(String(value), size) : null);
      if (bytes) return { sql: dialect.literals.blob(bytes, true), reload: true };
      const data = value ? readFile(value) : Buffer.alloc(0);
      return { sql: dialect.literals.blob(data, true), reload: !!value };
   }

   if (BIT.includes(type))
      return { sql: dialect.literals.bits(String(value)), reload: true };

   if (BOOLEAN.includes(type))
      return { sql: dialect.literals.boolean(value), reload: false };

   if (VECTOR.includes(type))
      return { sql: dialect.literals.vector(String(value)), reload: false };

   if (isSpatialType(type))
      return { sql: dialect.literals.spatial(String(value), type), reload: false };

   const bytes = BYTES_OR_TEXT.includes(type) ? textBytes(String(value)) : null;
   if (bytes) return { sql: dialect.literals.blob(bytes), reload: true };

   // Texts, JSON, arrays ({1,2,3}), types with their own syntax
   return { sql: dialect.quoteString(String(value)), reload: false };
}

/** Literal of a value read from a result row, to find the row again (WHERE of updates and deletes) */
export const rowValueLiteral = (dialect: QueryDialect, value: unknown): string => dialect.literals.of(binaryValue(value) ?? value);

/** Binary elements of an array as the text of PostgreSQL, the only engine that has them */
const withBinaryTexts = (values: unknown[]): unknown[] => values.map(value => {
   if (Array.isArray(value)) return withBinaryTexts(value);
   const bytes = binaryValue(value);
   return bytes ? `\\x${bytes.toString('hex')}` : value;
});

/** Condition matching a value read from a result row, appended to the column name */
function rowValueCondition (dialect: QueryDialect, value: unknown, column: ColumnRef): string {
   if (value === null || value === undefined) return 'IS NULL';
   const known = binaryValue(value) ?? value;
   if (column.type && (typeof known === 'string' || typeof known === 'number' || typeof known === 'bigint' || Buffer.isBuffer(known))) {
      const condition = dialect.typedEquals(known, column);
      if (condition) return condition;
   }
   if (Array.isArray(value)) return dialect.arrayEquals(withBinaryTexts(value), column);
   if (typeof value === 'object' && !binaryValue(value)) return dialect.jsonEquals(value, column);
   if (typeof value === 'string') return dialect.textEquals(value, column);
   if (typeof value === 'number' || typeof value === 'bigint') return dialect.numberEquals(value);
   return `= ${rowValueLiteral(dialect, value)}`;
}

/** Conditions that find a row by all its values, for a table without a key. `types`: the ones of the columns, by name */
export function rowConditions (dialect: QueryDialect, { schema, table }: Omit<ColumnRef, 'name'>, row: Record<string, unknown>, types: Record<string, string> = {}): Record<string, string> {
   return Object.fromEntries(Object.entries(row)
      .filter(([name]) => name !== '_antares_id')
      .map(([name, value]) => [name, rowValueCondition(dialect, value, { schema, table, name, type: types[name] })]));
}
