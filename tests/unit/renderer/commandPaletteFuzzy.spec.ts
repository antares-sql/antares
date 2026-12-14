import { describe, expect, it } from 'vitest';

import { fuzzyMatch, highlightMatch, prepareText } from '@/libs/commandPalette/fuzzy';

describe('command palette fuzzy matcher', () => {
   it('returns null when the letters are not all present in order', () => {
      expect(fuzzyMatch('xyz', 'run query')).toBeNull();
      expect(fuzzyMatch('yr', 'run query')).toBeNull();
   });

   it('matches a subsequence, case and accent insensitive', () => {
      expect(fuzzyMatch('RQ', 'run query')?.indices).toEqual([0, 4]);
      expect(fuzzyMatch('perche', 'Perché')).not.toBeNull();
   });

   it('prefers word starts and consecutive letters', () => {
      expect(fuzzyMatch('rq', 'run query').score).toBeGreaterThan(fuzzyMatch('rq', 'error query').score);
      expect(fuzzyMatch('tab', 'next tab').score).toBeGreaterThan(fuzzyMatch('tab', 'toggle a bar').score);
   });

   it('empty query matches everything with score 0', () => {
      expect(fuzzyMatch('', 'anything')).toEqual({ score: 0, indices: [] });
   });

   it('highlight escapes HTML and marks matched chars', () => {
      expect(highlightMatch('<a>b', [1])).toBe('&lt;<mark>a</mark>&gt;b');
   });
});

describe('prepared texts', () => {
   it('a prepared text matches like the plain one', () => {
      for (const [query, text] of [['rq', 'run query'], ['perche', 'Perché'], ['yr', 'run query']])
         expect(fuzzyMatch(query, prepareText(text))).toEqual(fuzzyMatch(query, text));
   });
});
