import { nonFiniteAsText } from 'common/libs/finiteValues';

/**
 * Columns of a Parquet file written from any engine: the values are first written as text, then each column takes
 * the first type of its candidates that reads back every value; text is always the last one.
 */

const INTEGERS = new Set([
   'INT', 'INTEGER', 'TINYINT', 'SMALLINT', 'MEDIUMINT', 'BIGINT', 'INT2', 'INT4', 'INT8', 'SERIAL', 'SMALLSERIAL', 'BIGSERIAL',
   'INT64', 'UTINYINT', 'USMALLINT', 'UINTEGER', 'UBIGINT', 'HUGEINT', 'UHUGEINT', 'YEAR'
]);
const DECIMALS = new Set(['NUMERIC', 'DECIMAL', 'NUMBER', 'MONEY', 'SMALLMONEY', 'NEWDECIMAL']);
const FLOATS = new Set(['FLOAT', 'DOUBLE', 'REAL', 'DOUBLE PRECISION', 'FLOAT4', 'FLOAT8']);
const BOOLEANS = new Set(['BOOL', 'BOOLEAN', 'BIT']);
const TIMES = new Set(['TIME', 'TIME WITHOUT TIME ZONE']);
const ZONED_TIMES = new Set(['TIMETZ', 'TIME WITH TIME ZONE']);
const TIMESTAMPS = new Set(['DATETIME', 'DATETIME2', 'SMALLDATETIME', 'TIMESTAMP', 'TIMESTAMP WITHOUT TIME ZONE', 'TIMESTAMP_S', 'TIMESTAMP_MS', 'TIMESTAMP_NS']);
const ZONED_TIMESTAMPS = new Set(['TIMESTAMPTZ', 'TIMESTAMP WITH TIME ZONE', 'DATETIMEOFFSET']);
const JSONS = new Set(['JSON', 'JSONB']);
const UUIDS = new Set(['UUID', 'UNIQUEIDENTIFIER']);

/** DuckDB types to try for a column of the given type, as the results show it */
export function typeCandidates (type: string | undefined): string[] {
   const name = (type ?? '').toUpperCase().replace(/\(.*\)/, '').replace(/\s+UNSIGNED$/, '').trim();
   // Parquet has no HUGEINT (DuckDB would write it as DOUBLE): wider integers are exact as UBIGINT or DECIMAL
   if (INTEGERS.has(name)) return ['BIGINT', 'UBIGINT', 'DECIMAL(38,0)', 'VARCHAR'];
   if (DECIMALS.has(name)) return ['DECIMAL', 'VARCHAR'];
   if (FLOATS.has(name)) return ['DOUBLE', 'VARCHAR'];
   if (BOOLEANS.has(name)) return ['BOOLEAN', 'VARCHAR'];
   if (name === 'DATE') return ['DATE', 'VARCHAR'];
   if (TIMES.has(name)) return ['TIME', 'VARCHAR'];
   if (ZONED_TIMES.has(name)) return ['TIMETZ', 'VARCHAR'];
   if (TIMESTAMPS.has(name)) return ['TIMESTAMP', 'VARCHAR'];
   if (ZONED_TIMESTAMPS.has(name)) return ['TIMESTAMPTZ', 'VARCHAR'];
   if (JSONS.has(name)) return ['JSON', 'VARCHAR'];
   if (UUIDS.has(name)) return ['UUID', 'VARCHAR'];
   return ['VARCHAR'];
}

/** A DECIMAL as wide as the widest value read; null beyond the 38 digits DuckDB holds */
export function decimalType (integerDigits: number, scale: number): string | null {
   const precision = Math.max(integerDigits + scale, 1);
   return precision > 38 ? null : `DECIMAL(${precision},${scale})`;
}

const pad = (n: number, length = 2) => String(n).padStart(length, '0');

/** Dates as the drivers build them, in local time, as the grid shows them */
const dateText = (date: Date) =>
   `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
   `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;

/** What JSON doesn't have, as text */
const jsonReplacer = (key: string, value: unknown) => typeof value === 'bigint' ? value.toString() : nonFiniteAsText(key, value);

/** Text of a value as DuckDB reads it back; bytes (or anything, in a binary column) as hexadecimal */
export function cellText (value: unknown, binary: boolean): string | null {
   if (value === null || value === undefined) return null;
   if (binary) {
      const bytes = Buffer.isBuffer(value) || value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(String(value));
      return bytes.toString('hex');
   }
   if (typeof value === 'string') return value;
   if (value instanceof Date) return dateText(value);
   if (typeof value === 'object') return JSON.stringify(value, jsonReplacer);
   return String(value);
}
