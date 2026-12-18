/**
 * Search of the database explorer: one term matched against schema names and element names.
 *
 * - A schema whose name contains the term shows all its elements.
 * - Otherwise it shows only the elements whose name contains the term.
 * - `schema.element` (term with a dot) matches elements of the schemas whose name contains the part before the dot;
 *   the plain term is matched too, so names containing dots still work.
 * - Schemas whose elements are not loaded yet stay visible: they may contain a match.
 */

export interface ExplorebarSearch {
   /** Lowercase trimmed term, empty when there is no search */
   term: string;
   /** Lowercase parts of a `schema.element` term, null when the term has no dot */
   qualified: { schema: string; element: string } | null;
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

export const parseExplorebarSearch = (input: string): ExplorebarSearch => {
   const term = (input || '').trim().toLowerCase();
   const dot = term.indexOf('.');
   const qualified = dot !== -1
      ? { schema: term.slice(0, dot).trim(), element: term.slice(dot + 1).trim() }
      : null;

   return { term, qualified };
};

export const schemaNameMatches = (search: ExplorebarSearch, schema: string): boolean =>
   !search.term || schema.toLowerCase().includes(search.term);

/** True when the schema part of a `schema.element` term matches the schema */
const qualifiedSchemaMatches = (search: ExplorebarSearch, schema: string): boolean =>
   search.qualified !== null && schema.toLowerCase().includes(search.qualified.schema);

export const elementMatches = (search: ExplorebarSearch, schema: string, element: string): boolean => {
   if (schemaNameMatches(search, schema)) return true;

   const name = element.toLowerCase();
   if (name.includes(search.term)) return true;

   return qualifiedSchemaMatches(search, schema) && name.includes(search.qualified.element);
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

export const isSchemaVisible = (search: ExplorebarSearch, schema: SearchableSchema, loaded: boolean): boolean => {
   if (schemaNameMatches(search, schema.name)) return true;

   // Elements unknown: keep it unless a `schema.element` term excludes it by name
   if (!loaded) return search.qualified === null || qualifiedSchemaMatches(search, schema.name);

   return schemaElements(schema).some(element => elementMatches(search, schema.name, element.name));
};

const escapeHtml = (text: string) => text.replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const highlight = (text: string, needle: string) => {
   if (!needle) return escapeHtml(text);

   // Split on the raw needle, then escape the pieces (a needle like "lt" never matches inside "&lt;")
   const regexp = new RegExp(`(${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
   return text.split(regexp)
      .map((part, i) => i % 2 ? `<span class="text-primary">${escapeHtml(part)}</span>` : escapeHtml(part))
      .join('');
};

/** HTML of a schema name with the matched part highlighted */
export const highlightSchemaName = (search: ExplorebarSearch, schema: string): string => {
   if (search.term && schema.toLowerCase().includes(search.term))
      return highlight(schema, search.term);
   if (qualifiedSchemaMatches(search, schema))
      return highlight(schema, search.qualified.schema);
   return escapeHtml(schema);
};

/** HTML of an element name with the matched part highlighted */
export const highlightElementName = (search: ExplorebarSearch, schema: string, element: string): string => {
   if (search.term && element.toLowerCase().includes(search.term))
      return highlight(element, search.term);
   if (qualifiedSchemaMatches(search, schema))
      return highlight(element, search.qualified.element);
   return escapeHtml(element);
};
