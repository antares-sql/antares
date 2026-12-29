import { quoteWithNul } from 'common/libs/quoteWithNul';
import { describe, expect, it } from 'vitest';

describe('quoteWithNul', () => {
   it('is a plain literal without the character', () => {
      expect(quoteWithNul('it\'s', 'char(0)')).toBe('\'it\'\'s\'');
   });

   it('uses a mark that is not in the text', () => {
      expect(quoteWithNul('a\0b', 'char(0)')).toBe('replace(\'a\\0b\', \'\\0\', char(0))');
      expect(quoteWithNul('\\0\0', 'char(0)')).toBe('replace(\'\\0\\\\0\', \'\\\\0\', char(0))');
   });
});
