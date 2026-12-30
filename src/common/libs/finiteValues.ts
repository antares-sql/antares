/** NaN and the infinities as text: JSON has none, and would write them as null */
export const nonFiniteAsText = (_key: string, value: unknown) =>
   typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;

/** A value with the NaN and the infinities in it as text; the same one when it has none */
export const finiteValues = <T>(value: T): T => {
   if (typeof value === 'number') return nonFiniteAsText('', value) as T;
   if (!value || typeof value !== 'object') return value;

   const isArray = Array.isArray(value);
   if (!isArray && Object.getPrototypeOf(value) !== Object.prototype) return value; // Dates, bytes, numbers with their text

   const entries = Object.entries(value).map(([key, item]) => [key, finiteValues(item), item] as const);
   if (entries.every(([, finite, item]) => finite === item)) return value;
   return (isArray ? entries.map(([, finite]) => finite) : Object.fromEntries(entries)) as T;
};
