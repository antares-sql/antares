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

/** Something mentioned with `@`: a table (id `schema.table`), a schema (id `schema`) or a query tab (id = tab uid) */
export interface AiMention {
   kind: 'table' | 'schema' | 'tab';
   id: string;
   /** Shown in the chip when the id is not readable (query tabs) */
   label?: string;
}

/** Title of a query tab, as in the tab bar and the context chip */
export function queryTabTitle (tab: { index?: number; elementName?: string; ai?: { title?: string } }): string {
   return tab.ai?.title || tab.elementName || `Query #${tab.index}`;
}

export interface MentionSuggestion extends AiMention {
   name: string;
   schema?: string;
}

const SCHEMA_SUGGESTIONS_LIMIT = 3;
const TAB_SUGGESTIONS_LIMIT = 3;

/** Schemas, query tabs, then tables matching what was typed after `@` */
export function mentionSuggestions<T extends { schema: string; name: string }> (
   schemas: string[],
   tables: T[],
   query: string,
   schema: string | null,
   tabs: { uid: string; title: string }[] = []
): MentionSuggestion[] {
   const q = query.toLowerCase();
   const rank = (s: string) => {
      const name = s.toLowerCase();
      const match = name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2;
      return match * 2 + (s === schema ? 0 : 1);
   };
   const schemaHits: MentionSuggestion[] = schemas
      .map(s => ({ s, r: rank(s) }))
      .filter(x => x.r < 4)
      .sort((a, b) => a.r - b.r || a.s.localeCompare(b.s))
      .slice(0, SCHEMA_SUGGESTIONS_LIMIT)
      .map(x => ({ kind: 'schema', id: x.s, name: x.s }));
   const tabRank = (title: string) => {
      const name = title.toLowerCase();
      return name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2;
   };
   const tabHits: MentionSuggestion[] = tabs
      .map(t => ({ t, r: tabRank(t.title) }))
      .filter(x => x.r < 2)
      .sort((a, b) => a.r - b.r)
      .slice(0, TAB_SUGGESTIONS_LIMIT)
      .map(x => ({ kind: 'tab', id: x.t.uid, name: x.t.title, label: x.t.title }));
   const tableHits: MentionSuggestion[] = tableSuggestions(tables, query, schema, SUGGESTIONS_LIMIT - schemaHits.length - tabHits.length)
      .map(t => ({ kind: 'table', id: `${t.schema}.${t.name}`, name: t.name, schema: t.schema }));
   return [...schemaHits, ...tabHits, ...tableHits];
}
