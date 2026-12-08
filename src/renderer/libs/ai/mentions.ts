/*
 * `@table` mentions and `/command`s typed in the AI chat input.
 */

/** The mention being typed at the caret: `@` starts a word, `/` starts the message */
export function mentionAt (text: string, caret: number, trigger: '@' | '/'): { start: number; query: string } | null {
   const before = text.slice(0, caret);
   const start = before.lastIndexOf(trigger);
   if (start < 0) return null;
   if (trigger === '/' && start !== 0) return null;
   if (trigger === '@' && start > 0 && !/\s/.test(before[start - 1])) return null;
   const query = before.slice(start + 1);
   if (/\s/.test(query)) return null;
   return { start, query };
}

const SUGGESTIONS_LIMIT = 8;

/** Tables matching what was typed after `@`: prefix matches first, then substring; the current schema first */
export function tableSuggestions<T extends { schema: string; name: string }> (tables: T[], query: string, schema: string | null, limit = SUGGESTIONS_LIMIT): T[] {
   const q = query.toLowerCase();
   const rank = (t: T) => {
      const name = t.name.toLowerCase();
      const match = name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2;
      return match * 2 + (t.schema === schema ? 0 : 1);
   };
   return tables
      .map(t => ({ t, r: rank(t) }))
      .filter(x => x.r < 4)
      .sort((a, b) => a.r - b.r || a.t.name.localeCompare(b.t.name))
      .slice(0, limit)
      .map(x => x.t);
}
