/**
 * Expression with exactly this double, for the engines that round while reading the digits of a number
 * (`0.23970861584022018` becomes `0.23970861584022016` in Firebird). Digits an integer can keep, moved by a power of ten
 * that is exact as well, are read right by all of them; the others are written as an integer by a power of two.
 */
export function exactDouble (text: string): string {
   const value = Number(text);
   // Zero, or out of the range of a double: the engine refuses it
   if (!value || !Number.isFinite(value)) return /e/i.test(text) ? text : `${text}e0`;

   const [, sign, integer, fraction = '', exponent = '0'] = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value));
   const digits = `${integer}${fraction}`.replace(/^0+/, '');
   const scale = Number(exponent) - fraction.length;
   if (digits.length <= 16 && Number(digits) <= Number.MAX_SAFE_INTEGER && Math.abs(scale) <= 22)
      return exponent === '0' ? `${value}e0` : String(value);

   let mantissa = Math.abs(value);
   let power = 0;
   for (; mantissa > Number.MAX_SAFE_INTEGER; power++) mantissa /= 2;
   for (; !Number.isInteger(mantissa); power--) mantissa *= 2;
   return `${sign}${mantissa}e0*POWER(2e0,${power})`;
}

/** Characters of a number without exponent that every engine reads as it is: with more, a decimal has no room for its digits */
const MAX_PLAIN = 30;

/**
 * The digits of a value for a FLOAT, DOUBLE or REAL column, as written or shown: only the ones the engine would change
 * are written in another way. Without exponent they are a decimal: MySQL cuts a long one to 65 digits, or to 0, and
 * SQL Server refuses it. `roundsDoubles`: the engine is one of those of exactDouble()
 */
export function doubleLiteral (text: string, roundsDoubles = false, maxPlain = MAX_PLAIN): string {
   const value = Number(text);
   if (roundsDoubles && value && Number.isFinite(value)) {
      const exact = exactDouble(text);
      if (exact.includes('POWER') || (text.length > maxPlain && !/e/i.test(text))) return exact;
   }
   if (/e/i.test(text) || text.length <= maxPlain) return text;
   return Number.isFinite(value) ? String(value) : `${text}e0`; // Out of range: refused, not cut
}
