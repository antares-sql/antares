import { FLOAT, NUMBER } from '../fieldTypes';

/**
 * Numeric types, plus the names drivers give to result columns (mysql2 NEWDECIMAL, pg INT8/FLOAT8,
 * Firebird INT128/DECFLOAT) and SQLite affinity names (`UNSIGNED BIG INT`)
 */
const NUMERIC_TYPES = new Set([
   ...NUMBER,
   ...FLOAT,
   'NEWDECIMAL',
   'INT2',
   'INT4',
   'INT8',
   'FLOAT4',
   'FLOAT8',
   'INT128',
   'DECFLOAT',
   'NUMBER',
   'BIG INT'
]);

/** Answers by type: the grids ask for every cell they render */
const cache = new Map<string, boolean>();

/** Column type holding numbers, whatever its length/precision and MySQL modifiers (`DECIMAL(10,2) UNSIGNED`) */
export const isNumericType = (type: string): boolean => {
   const key = type ?? '';
   let numeric = cache.get(key);

   if (numeric === undefined) {
      const base = key
         .toUpperCase()
         .replace(/\(.*\)/, '')
         .replace(/\b(UNSIGNED|ZEROFILL)\b/g, '')
         .replace(/\s+/g, ' ')
         .trim();
      numeric = NUMERIC_TYPES.has(base);
      cache.set(key, numeric);
   }

   return numeric;
};
