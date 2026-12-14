import { FLOAT, NUMBER } from '../fieldTypes';

/** Numeric types, plus the names drivers give to result columns (mysql2 NEWDECIMAL, pg INT8/FLOAT8, Firebird INT128/DECFLOAT) */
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
   'NUMBER'
]);

/** Column type holding numbers, whatever its length/precision and MySQL modifiers (`DECIMAL(10,2) UNSIGNED`) */
export const isNumericType = (type: string): boolean => {
   const base = (type ?? '')
      .toUpperCase()
      .replace(/\(.*\)/, '')
      .replace(/\b(UNSIGNED|ZEROFILL)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
   return NUMERIC_TYPES.has(base);
};
