/**
 * Values of an ENUM or SET column, from their quoted list (`TableField.enumValues`, e.g. `'a','b, c','it''s'`).
 * Empty when the list is missing.
 */
export function parseEnumValues (list: string | null | undefined): string[] {
   return [...(list ?? '').matchAll(/'((?:[^']|'')*)'/g)].map(match => match[1].replaceAll('\'\'', '\''));
}

/** Chosen values of a SET, stored as a comma separated string (its values can't contain commas) */
export function splitSetValue (value: unknown): string[] {
   return value === null || value === undefined || value === '' ? [] : String(value).split(',');
}

/** Value of a SET with these values, in the order of the column definition as the server returns it */
export function joinSetValue (values: string[], available: string[]): string {
   return available.filter(value => values.includes(value)).join(',');
}
