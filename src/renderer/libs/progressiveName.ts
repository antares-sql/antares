/**
 * Name of a new element followed by the next number: `field_1`, `field_2`...
 * Always after the highest one in use (case-insensitive, as the names are in most engines), so a number isn't reused
 * while its elements are still there.
 */
export const progressiveName = (base: string, names: string[]): string => {
   const prefix = `${base}_`.toLowerCase();
   const last = names.reduce((max, name) => {
      const lower = (name ?? '').toLowerCase();
      const suffix = lower.startsWith(prefix) ? lower.slice(prefix.length) : '';
      // Longer numbers are something else (a date, an id)
      return /^\d{1,6}$/.test(suffix) ? Math.max(max, +suffix) : max;
   }, 0);

   return `${base}_${last + 1}`;
};
