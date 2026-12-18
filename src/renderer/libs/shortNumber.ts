/** Numbers written by an engine with all their decimals, shortened to be read; anything else (dates, integers, inf) as it is */
export function shortNumber (value: string | null): string | null {
   if (value === null || !/^-?\d+\.\d+(e[+-]?\d+)?$/i.test(value)) return value;

   const number = Number(value);
   if (/e/i.test(value) || (number !== 0 && Math.abs(number) < 0.001)) return String(Number(number.toPrecision(4)));
   // Otherwise cut as a text: a number would lose digits of the big ones
   return /\.\d{5,}$/.test(value) && Math.abs(number) < 1e11 ? String(Number(number.toFixed(4))) : value.replace(/\.0+$/, '');
}
