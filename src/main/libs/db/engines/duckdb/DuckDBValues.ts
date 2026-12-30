import type { DuckDBType, DuckDBValue } from '@duckdb/node-api';
import { literalsOf } from 'common/libs/sqlLiterals';

/**
 * Type ids of DuckDBTypeId used here. Copied: importing the enum would load the native library (60+ MB)
 * at startup for everyone, also without DuckDB connections.
 */
export const TypeId = {
   FLOAT: 10,
   DOUBLE: 11,
   TIMESTAMP: 12,
   TIME: 14,
   BLOB: 18,
   DECIMAL: 19,
   TIMESTAMP_S: 20,
   TIMESTAMP_MS: 21,
   TIMESTAMP_NS: 22,
   LIST: 24,
   STRUCT: 25,
   MAP: 26,
   UNION: 28,
   BIT: 29,
   TIME_TZ: 30,
   TIMESTAMP_TZ: 31,
   ARRAY: 33,
   SQLNULL: 36
};

const WITH_TIME = new Set([
   TypeId.TIMESTAMP, TypeId.TIME, TypeId.TIMESTAMP_S, TypeId.TIMESTAMP_MS, TypeId.TIMESTAMP_NS, TypeId.TIME_TZ, TypeId.TIMESTAMP_TZ
]);

export const hasTime = (type: DuckDBType) => WITH_TIME.has(type.typeId as number);

/** Type of a result column as in getTableColumns(), with the precision of decimals */
export function resultType (type: DuckDBType): { type: string; length?: number; scale?: number } {
   const { typeId, alias } = type as { typeId: number; alias?: string };
   if (alias) return { type: alias };
   if (typeId === TypeId.SQLNULL) return { type: 'NULL' };
   // BIT values of the other engines are binary in the grids, here they are text: BITSTRING is an alias of DuckDB
   if (typeId === TypeId.BIT) return { type: 'BITSTRING' };
   if (typeId === TypeId.DECIMAL) {
      const { width, scale } = type as unknown as { width: number; scale: number };
      return { type: 'DECIMAL', length: width, scale };
   }
   return { type: String(type) };
}

/** Shortest decimal number that is the same 32 bit float: 1.1, not 1.100000023841858 */
export function shortestFloat (value: number): number {
   for (let digits = 6; digits < 9; digits++) {
      const short = Number(value.toPrecision(digits));
      if (Math.fround(short) === value) return short;
   }
   return Number(value.toPrecision(9));
}

const convertNumber = (value: number, typeId: number) => {
   if (!Number.isFinite(value)) return String(value); // NaN, Infinity: lost when rows are cloned as JSON
   return typeId === TypeId.FLOAT ? shortestFloat(value) : value;
};

const MAX_INT64 = 9223372036854775807n;
const MAX_HUGEINT = 2n ** 127n - 1n;

/** Element of a nested value in its text form: quoted, with the escapes DuckDB reads back */
function nestedText (value: DuckDBValue): string {
   if (value === null || value === undefined) return 'NULL';
   if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') return String(value);
   if (typeof value === 'object' && ('items' in value || 'entries' in value)) return valueText(value);

   const text = typeof value === 'string' ? value : valueText(value);
   return `'${text.replaceAll('\\', '\\\\').replaceAll('\'', '\\\'')}'`;
}

/**
 * Text of a value that is the same value when DuckDB reads it back, as the edits of the cells do. The driver's own text
 * is not: it doubles the quotes in nested values (DuckDB drops them) and writes the infinite dates as a date far away.
 */
function valueText (value: DuckDBValue): string {
   const { items, entries } = value as unknown as { items?: DuckDBValue[]; entries?: Record<string, DuckDBValue> | { key: DuckDBValue; value: DuckDBValue }[] };
   if (Array.isArray(items)) return `[${items.map(nestedText).join(', ')}]`; // LIST, ARRAY
   if (Array.isArray(entries)) return `{${entries.map(entry => `${nestedText(entry.key)}=${nestedText(entry.value)}`).join(', ')}}`; // MAP
   if (entries && typeof entries === 'object') // STRUCT
      return `{${Object.entries(entries).map(([key, item]) => `${nestedText(key)}: ${nestedText(item)}`).join(', ')}}`;

   const { days, seconds, millis } = value as unknown as { days?: number; seconds?: bigint; millis?: bigint };
   const isInterval = 'months' in (value as object);

   if (!isInterval) {
      if (days === 2147483647 || seconds === MAX_INT64 || millis === MAX_INT64) return 'infinity';
      if (days === -2147483647 || seconds === -MAX_INT64 || millis === -MAX_INT64) return '-infinity';
   }
   return String(value);
}

/** Value for the results: numbers when exact, Buffer for BLOB, DuckDB text for everything else (dates, lists, structs...) */
export function convertValue (value: DuckDBValue, typeId: number): unknown {
   if (value === null || value === undefined) return null;

   switch (typeof value) {
      case 'number':
         return convertNumber(value, typeId);
      case 'bigint': // Beyond 2^53 a number would be rounded (it may be a primary key)
         return value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER ? Number(value) : String(value);
      case 'boolean':
      case 'string':
         return value;
   }

   if (typeId === TypeId.BLOB) return Buffer.from((value as unknown as { bytes: Uint8Array }).bytes);
   return valueText(value);
}

const literals = literalsOf('duckdb');
const quote = (text: string) => literals.string(text);

/**
 * SQL literal that gives back the same value when inserted in a column of its type (SQL dumps).
 * Nested values are written as constructors: their text form does not quote what it contains. The type of a constructor
 * comes from its elements, not from the column: without a cast `['1.5', 2]` is a list of integers, read as [2, 2].
 */
export function valueLiteral (value: DuckDBValue, isNested = false): string {
   if (value === null || value === undefined) return 'NULL';

   switch (typeof value) {
      case 'number':
         if (Number.isInteger(value) && Math.abs(value) < 1e15 && !Object.is(value, -0)) return String(value);
         // As text: 1.0000000000000002 would be read as a DECIMAL and then rounded
         return `${quote(Object.is(value, -0) ? '-0' : String(value))}${isNested ? '::DOUBLE' : ''}`;
      case 'bigint':
         return isNested && value > MAX_HUGEINT ? `${quote(String(value))}::UHUGEINT` : String(value);
      case 'boolean':
         return value ? 'TRUE' : 'FALSE';
      case 'string':
         return quote(value);
   }

   const nested = value as unknown as Record<string, unknown>;

   if (nested.bytes instanceof Uint8Array)
      return literals.blob(Buffer.from(nested.bytes));

   if (Array.isArray(nested.items)) // LIST, ARRAY
      return `[${(nested.items as DuckDBValue[]).map(item => valueLiteral(item, true)).join(', ')}]`;

   if (Array.isArray(nested.entries)) { // MAP
      const entries = nested.entries as { key: DuckDBValue; value: DuckDBValue }[];
      return `MAP {${entries.map(entry => `${valueLiteral(entry.key, true)}: ${valueLiteral(entry.value, true)}`).join(', ')}}`;
   }

   if (nested.entries && typeof nested.entries === 'object') // STRUCT
      return `{${Object.entries(nested.entries as Record<string, DuckDBValue>).map(([key, item]) => `${quote(key)}: ${valueLiteral(item, true)}`).join(', ')}}`;

   if (typeof nested.tag === 'string' && 'value' in nested) // UNION
      return `union_value("${nested.tag.replaceAll('"', '""')}" := ${valueLiteral(nested.value as DuckDBValue, true)})`;

   return quote(valueText(value));
}
