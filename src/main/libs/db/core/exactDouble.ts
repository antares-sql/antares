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
