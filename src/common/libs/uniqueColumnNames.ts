/**
 * Unique names for the columns of a result set: later duplicates get a numeric suffix (id, id_2, id_3).
 * `prefixes` (e.g. "table." for nested results) are part of the key: the same name in different
 * tables is not a duplicate.
 */
export function uniqueColumnNames (names: string[], prefixes: string[] = []): string[] {
   const keys = new Set(names.map((name, i) => `${prefixes[i] ?? ''}${name}`));
   const used = new Set<string>();

   return names.map((name, i) => {
      const prefix = prefixes[i] ?? '';
      let unique = name;

      // A suffixed name must not clash with a real column either (SELECT a, a, a_2)
      for (let n = 2; used.has(`${prefix}${unique}`) || (unique !== name && keys.has(`${prefix}${unique}`)); n++)
         unique = `${name}_${n}`;

      used.add(`${prefix}${unique}`);
      return unique;
   });
}
