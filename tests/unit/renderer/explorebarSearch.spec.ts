import { describe, expect, it } from 'vitest';

import {
   elementMatches,
   highlightElementName,
   highlightSchemaName,
   isSchemaVisible,
   isValidExplorebarSearch,
   isWholeSchemaShown,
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

describe('regular expressions', () => {
   const regex = (pattern: string) => parseExplorebarSearch(pattern, true);
   const sakila = schema('sakila', ['actor', 'staff', 'store', 'film_actor']);

   it('is a plain search unless asked', () => {
      expect(elementMatches(parseExplorebarSearch('^act'), 'sakila', 'actor')).toBe(false);
   });

   it('matches names whatever their case', () => {
      expect(elementMatches(regex('^ACT'), 'sakila', 'actor')).toBe(true);
      expect(elementMatches(regex('^act'), 'sakila', 'film_actor')).toBe(false);
      expect(elementMatches(regex('^film|re$'), 'sakila', 'store')).toBe(true);
      expect(elementMatches(regex('\\D'), 'sakila', '123')).toBe(false);
   });

   it('takes the dot as any character', () => {
      expect(elementMatches(regex('sakila.actor'), 'sakila', 'actor')).toBe(false);
      expect(elementMatches(regex('^st.r'), 'sakila', 'store')).toBe(true);
   });

   it('shows only the matching elements of a schema whose name matches too', () => {
      expect(elementMatches(regex('^s'), 'sakila', 'actor')).toBe(false);
      expect(isWholeSchemaShown(regex('^s'), sakila)).toBe(false);
      expect(isSchemaVisible(regex('^s'), sakila, true)).toBe(true);
   });

   it('shows the whole schema when only its name matches', () => {
      expect(isWholeSchemaShown(regex('^sak'), sakila)).toBe(true);
      expect(isWholeSchemaShown(regex('^nothing'), sakila)).toBe(false);
      expect(isWholeSchemaShown(parseExplorebarSearch('sak'), sakila)).toBe(false);
   });

   it('hides loaded schemas with no match and keeps the ones not loaded', () => {
      expect(isSchemaVisible(regex('^invoice'), sakila, true)).toBe(false);
      expect(isSchemaVisible(regex('^invoice'), schema('chinook'), false)).toBe(true);
   });

   it('shows everything without a pattern', () => {
      expect(isSchemaVisible(regex(' '), sakila, true)).toBe(true);
      expect(elementMatches(regex(''), 'sakila', 'actor')).toBe(true);
      expect(highlightElementName(regex(''), 'sakila', 'actor')).toBe('actor');
   });

   it('tells the invalid patterns', () => {
      expect(isValidExplorebarSearch('(abc', true)).toBe(false);
      expect(isValidExplorebarSearch('(abc', false)).toBe(true);
      expect(isValidExplorebarSearch('(abc)', true)).toBe(true);
   });

   it('highlights every match, with groups and empty matches', () => {
      expect(highlightElementName(regex('(a)(c)'), 's', 'actor')).toBe('<span class="text-primary">ac</span>tor');
      expect(highlightElementName(regex('^'), 's', 'actor')).toBe('actor');
      expect(highlightElementName(regex('x*'), 's', '<x>')).toBe('&lt;<span class="text-primary">x</span>&gt;');
      expect(highlightSchemaName(regex('a.'), 'sakila')).toBe('s<span class="text-primary">ak</span>ila');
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
