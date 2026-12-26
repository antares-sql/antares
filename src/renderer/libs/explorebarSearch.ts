/**
 * Search of the database explorer: one term matched against schema names and element names.
 *
 * - A schema whose name contains the term shows all its elements.
 * - Otherwise it shows only the elements whose name contains the term.
 * - `schema.element` (term with a dot) matches elements of the schemas whose name contains the part before the dot;
 *   the plain term is matched too, so names containing dots still work.
 * - Schemas whose elements are not loaded yet stay visible: they may contain a match.
 *
 * With a regular expression the dot has no special meaning, and a schema whose name matches shows only its matching
 * elements when there are some (`^s` in `sakila` is `staff` and `store`), all of them otherwise.
 */

export interface ExplorebarSearch {
   /** Trimmed term, lowercase unless it's a regular expression; empty when there is no search */
   term: string;
   /** Lowercase parts of a `schema.element` term, null when the term has no dot */
   qualified: { schema: string; element: string } | null;
   /** Only when searching with a regular expression */
   regexp?: RegExp;
}

export interface SearchableSchema {
   name: string;
   tables: { name: string }[];
   triggers: { name: string }[];
   procedures: { name: string }[];
   functions: { name: string }[];
   triggerFunctions?: { name: string }[];
   schedulers: { name: string }[];
   userTypes?: { name: string }[];
   sequences?: { name: string }[];
}

const toRegExp = (pattern: string) => new RegExp(pattern, 'i');

export const isValidExplorebarSearch = (input: string, isRegex: boolean): boolean => {
   if (!isRegex) return true;
   try {
      toRegExp(input.trim());
      return true;
   }
   catch {
      return false;
   }
};

/** An invalid regular expression throws: check it with isValidExplorebarSearch() */
export const parseExplorebarSearch = (input: string, isRegex = false): ExplorebarSearch => {
   if (isRegex) {
      const term = (input || '').trim();
      return term ? { term, qualified: null, regexp: toRegExp(term) } : { term, qualified: null };
   }

   const term = (input || '').trim().toLowerCase();
   const dot = term.indexOf('.');
   const qualified = dot !== -1
      ? { schema: term.slice(0, dot).trim(), element: term.slice(dot + 1).trim() }
      : null;

   return { term, qualified };
};

/** True when the whole term, not its `schema.element` parts, matches the name */
const nameMatches = (search: ExplorebarSearch, name: string): boolean =>
   search.regexp ? search.regexp.test(name) : name.toLowerCase().includes(search.term);

export const schemaNameMatches = (search: ExplorebarSearch, schema: string): boolean =>
   !search.term || nameMatches(search, schema);

/** True when the schema part of a `schema.element` term matches the schema */
const qualifiedSchemaMatches = (search: ExplorebarSearch, schema: string): boolean =>
   search.qualified !== null && schema.toLowerCase().includes(search.qualified.schema);

export const elementMatches = (search: ExplorebarSearch, schema: string, element: string): boolean => {
   if (search.regexp) return nameMatches(search, element);
   if (schemaNameMatches(search, schema) || nameMatches(search, element)) return true;

   return qualifiedSchemaMatches(search, schema) && element.toLowerCase().includes(search.qualified.element);
};

const schemaElements = (schema: SearchableSchema) => [
   ...schema.tables,
   ...schema.triggers,
   ...schema.procedures,
   ...schema.functions,
   ...(schema.triggerFunctions || []),
   ...schema.schedulers,
   ...(schema.userTypes || []),
   ...(schema.sequences || [])
];

/** True when a regular expression matches the name of the schema and none of its elements: they are all shown */
export const isWholeSchemaShown = (search: ExplorebarSearch, schema: SearchableSchema): boolean =>
   !!search.regexp &&
   schemaNameMatches(search, schema.name) &&
   !schemaElements(schema).some(element => elementMatches(search, schema.name, element.name));

export const isSchemaVisible = (search: ExplorebarSearch, schema: SearchableSchema, loaded: boolean): boolean => {
   if (schemaNameMatches(search, schema.name)) return true;

   // Elements unknown: keep it unless a `schema.element` term excludes it by name
   if (!loaded) return search.qualified === null || qualifiedSchemaMatches(search, schema.name);

   return schemaElements(schema).some(element => elementMatches(search, schema.name, element.name));
};

const escapeHtml = (text: string) => text.replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The text is matched raw and its pieces are escaped (a needle like "lt" never matches inside "&lt;") */
const highlightMatches = (text: string, regexp: RegExp) => {
   let html = '';
   let end = 0;
   for (const match of text.matchAll(new RegExp(regexp.source, 'gi'))) {
      if (!match[0]) continue; // e.g. "^" or "a*"
      html += `${escapeHtml(text.slice(end, match.index))}<span class="text-primary">${escapeHtml(match[0])}</span>`;
      end = match.index + match[0].length;
   }
   return html + escapeHtml(text.slice(end));
};

const highlight = (text: string, needle: string) =>
   needle ? highlightMatches(text, new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))) : escapeHtml(text);

/** HTML of a schema name with the matched part highlighted */
export const highlightSchemaName = (search: ExplorebarSearch, schema: string): string => {
   if (search.regexp) return highlightMatches(schema, search.regexp);
   if (search.term && schema.toLowerCase().includes(search.term))
      return highlight(schema, search.term);
   if (qualifiedSchemaMatches(search, schema))
      return highlight(schema, search.qualified.schema);
   return escapeHtml(schema);
};

/** HTML of an element name with the matched part highlighted */
export const highlightElementName = (search: ExplorebarSearch, schema: string, element: string): string => {
   if (search.regexp) return highlightMatches(element, search.regexp);
   if (search.term && element.toLowerCase().includes(search.term))
      return highlight(element, search.term);
   if (qualifiedSchemaMatches(search, schema))
      return highlight(element, search.qualified.element);
   return escapeHtml(element);
};
