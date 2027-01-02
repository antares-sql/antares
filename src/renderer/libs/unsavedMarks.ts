/** As the inputs show it: a number is the same as its text, and nothing (null, NaN) is an empty text */
const shown = (value: unknown) => {
   const json = JSON.stringify(value);
   if (json === undefined || json === 'null') return '';
   return typeof value === 'object' ? json : String(value);
};

/** Whether a field of an element is changed and not saved yet */
export const isFieldChanged = <T extends object>(original: T, local: T, field: keyof T): boolean =>
   !!original && !!local && shown(original[field]) !== shown(local[field]);
