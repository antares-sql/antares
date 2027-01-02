/**
 * Multiple choice of BaseSelect: the value toggled in a new list. A value added goes at the end,
 * so the ones already chosen keep their place (e.g. chart series keep their colors)
 */
export function toggleSelection<T> (values: T[] | null | undefined, value: T): T[] {
   const list = values ?? [];
   return list.includes(value) ? list.filter(item => item !== value) : [...list, value];
}

/** `allowCustom` of BaseSelect: the text to offer as a value of its own, null when empty or already an option */
export function customValue (text: string | null | undefined, values: unknown[]): string | null {
   const value = (text ?? '').trim();
   return value && !values.includes(value) ? value : null;
}

interface TypeGroup { group: string; types: { name: string }[] }

/** Lists of types with the ones in use that aren't there (arrays, types of other schemas): without them the select would look empty */
export function withUsedTypes (groups: TypeGroup[], used: (string | null | undefined)[]): (TypeGroup | { name: string })[] {
   const known = new Set(groups.flatMap(({ types }) => types.map(({ name }) => name)));
   return [...[...new Set(used)].filter(name => name && !known.has(name)).map(name => ({ name })), ...groups];
}
