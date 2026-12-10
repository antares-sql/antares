import { describe, expect, it } from 'vitest';

import {
   elementMatches,
   highlightElementName,
   highlightSchemaName,
   isSchemaVisible,
   parseExplorebarSearch,
   SearchableSchema
} from '@/libs/explorebarSearch';

const schema = (name: string, tables: string[] = [], procedures: string[] = []): SearchableSchema => ({
   name,
   tables: tables.map(name => ({ name })),
   triggers: [],
   procedures: procedures.map(name => ({ name })),
   functions: [],
   schedulers: []
});

describe('parseExplorebarSearch', () => {
   it('lowercases and trims the term', () => {
      expect(parseExplorebarSearch('  Users ')).toEqual({ term: 'users', qualified: null });
   });

   it('splits a schema.element term on the first dot', () => {
      expect(parseExplorebarSearch('Public.Us')).toEqual({ term: 'public.us', qualified: { schema: 'public', element: 'us' } });
   });
});

describe('isSchemaVisible', () => {
   const sakila = schema('sakila', ['actor', 'film'], ['rewards_report']);

   it('shows every schema without a term', () => {
      expect(isSchemaVisible(parseExplorebarSearch(''), sakila, true)).toBe(true);
   });

   it('shows a schema whose name matches', () => {
      expect(isSchemaVisible(parseExplorebarSearch('sak'), sakila, true)).toBe(true);
   });

   it('shows a loaded schema with matching elements of any type', () => {
      expect(isSchemaVisible(parseExplorebarSearch('film'), sakila, true)).toBe(true);
      expect(isSchemaVisible(parseExplorebarSearch('reward'), sakila, true)).toBe(true);
   });

   it('hides a loaded schema with no match', () => {
      expect(isSchemaVisible(parseExplorebarSearch('invoice'), sakila, true)).toBe(false);
   });

   it('keeps a schema that is not loaded yet', () => {
      expect(isSchemaVisible(parseExplorebarSearch('invoice'), schema('chinook'), false)).toBe(true);
   });

   it('hides a schema not loaded yet when the schema part of schema.element does not match', () => {
      expect(isSchemaVisible(parseExplorebarSearch('sak.film'), schema('chinook'), false)).toBe(false);
      expect(isSchemaVisible(parseExplorebarSearch('chin.film'), schema('chinook'), false)).toBe(true);
   });

   it('matches schema.element terms', () => {
      expect(isSchemaVisible(parseExplorebarSearch('sak.fil'), sakila, true)).toBe(true);
      expect(isSchemaVisible(parseExplorebarSearch('sak.invoice'), sakila, true)).toBe(false);
      expect(isSchemaVisible(parseExplorebarSearch('other.film'), sakila, true)).toBe(false);
   });
});

describe('elementMatches', () => {
   it('matches every element of a schema whose name matches', () => {
      expect(elementMatches(parseExplorebarSearch('sak'), 'sakila', 'actor')).toBe(true);
   });

   it('matches elements by name', () => {
      expect(elementMatches(parseExplorebarSearch('act'), 'sakila', 'actor')).toBe(true);
      expect(elementMatches(parseExplorebarSearch('act'), 'sakila', 'film')).toBe(false);
   });

   it('matches every element of the schema with an empty element part', () => {
      expect(elementMatches(parseExplorebarSearch('sakila.'), 'sakila', 'film')).toBe(true);
      expect(elementMatches(parseExplorebarSearch('sakila.'), 'chinook', 'album')).toBe(false);
   });

   it('still matches names containing a dot', () => {
      expect(elementMatches(parseExplorebarSearch('v1.2'), 'app', 'log_v1.2')).toBe(true);
   });
});

describe('highlight', () => {
   it('highlights the matched part of schema and element names', () => {
      const search = parseExplorebarSearch('ak');
      expect(highlightSchemaName(search, 'sakila')).toBe('s<span class="text-primary">ak</span>ila');
      expect(highlightElementName(search, 'sakila', 'film')).toBe('film');
   });

   it('highlights both parts of a schema.element term', () => {
      const search = parseExplorebarSearch('sak.FIL');
      expect(highlightSchemaName(search, 'sakila')).toBe('<span class="text-primary">sak</span>ila');
      expect(highlightElementName(search, 'sakila', 'film')).toBe('<span class="text-primary">fil</span>m');
   });

   it('escapes HTML without matching inside entities', () => {
      expect(highlightElementName(parseExplorebarSearch('lt'), 's', '<alt>')).toBe('&lt;a<span class="text-primary">lt</span>&gt;');
   });
});
