/**
 * Writes a number without exponent. String() switches to scientific notation below 1e-6 and from 1e21
 * (`1e-7`, `1.5e+21`), which is hard to read in a grid and not understood by every spreadsheet.
 * The digits are the ones String() writes, so the text still gives back the same number.
 */
export const numberToPlainString = (value: number): string => {
   const text = String(value);
   const match = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
   if (!match) return text; // Already plain, or NaN / Infinity

   const [, sign, intDigit, fraction = '', exp] = match;
   const exponent = Number(exp);
   const digits = intDigit + fraction;

   if (exponent < 0)
      return `${sign}0.${'0'.repeat(-exponent - 1)}${digits}`;

   return `${sign}${digits}${'0'.repeat(exponent - fraction.length)}`;
};

/** Numbers as plain text (see numberToPlainString), any other value unchanged */
export const plainNumber = <T>(value: T): T | string =>
   typeof value === 'number' ? numberToPlainString(value) : value;
