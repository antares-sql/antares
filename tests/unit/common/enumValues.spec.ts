import { joinSetValue, parseEnumValues, splitSetValue } from 'common/libs/enumValues';
import { describe, expect, it } from 'vitest';

describe('parseEnumValues', () => {
   it('reads the quoted values', () => {
      expect(parseEnumValues('\'G\',\'PG-13\',\'Deleted Scenes\'')).toEqual(['G', 'PG-13', 'Deleted Scenes']);
   });

   it('keeps commas, parentheses, quotes and empty values', () => {
      expect(parseEnumValues('\'a, b\',\'c (d)\',\'it\'\'s\',\'\'')).toEqual(['a, b', 'c (d)', 'it\'s', '']);
   });

   it('is empty without a list', () => {
      expect(parseEnumValues(null)).toEqual([]);
      expect(parseEnumValues('')).toEqual([]);
   });
});

describe('SET values', () => {
   it('splits the stored string', () => {
      expect(splitSetValue('a,b')).toEqual(['a', 'b']);
      expect(splitSetValue('')).toEqual([]);
      expect(splitSetValue(null)).toEqual([]);
   });

   it('joins in the order of the definition, not of the choice', () => {
      expect(joinSetValue(['c', 'a'], ['a', 'b', 'c'])).toBe('a,c');
      expect(joinSetValue([], ['a'])).toBe('');
   });
});
