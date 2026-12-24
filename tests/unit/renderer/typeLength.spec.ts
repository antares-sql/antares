import { describe, expect, it } from 'vitest';

import { cleanLength, joinTypeLength, splitTypeLength, tidyTypeLength } from '@/libs/typeLength';

describe('type length', () => {
   it('splits the length from the types PostgreSQL returns', () => {
      expect(splitTypeLength('character varying(50)')).toEqual({ name: 'character varying', length: '50' });
      expect(splitTypeLength('numeric(8,3)')).toEqual({ name: 'numeric', length: '8,3' });
      expect(splitTypeLength('integer')).toEqual({ name: 'integer', length: '' });
      expect(splitTypeLength('')).toEqual({ name: '', length: '' });
   });

   it('leaves alone the types whose length is not at the end, and quoted names', () => {
      for (const type of ['timestamp(3) without time zone', 'character varying(50)[]', '"odd(5)"'])
         expect(splitTypeLength(type)).toEqual({ name: type, length: '' });
   });

   it('joins them back, without brackets when there is no length', () => {
      expect(joinTypeLength('NUMERIC', '10, 2')).toBe('NUMERIC(10, 2)');
      expect(joinTypeLength('CHARACTER VARYING', '')).toBe('CHARACTER VARYING');
      expect(splitTypeLength(joinTypeLength('NUMERIC', '10,'))).toEqual({ name: 'NUMERIC', length: '10,' });
   });

   it('accepts only what a length can have', () => {
      expect(cleanLength('5a0', false)).toBe('50');
      expect(cleanLength('5,2', false)).toBe('52');
      expect(cleanLength('10, 2x', true)).toBe('10, 2');
      expect(cleanLength('3,-2', true)).toBe('3,-2');
   });

   it('tidies a length left half written', () => {
      expect(tidyTypeLength('NUMERIC(10, )')).toBe('NUMERIC(10)');
      expect(tidyTypeLength('NUMERIC( )')).toBe('NUMERIC');
      expect(tidyTypeLength('NUMERIC(10, 2)')).toBe('NUMERIC(10, 2)');
      expect(tidyTypeLength('INTEGER')).toBe('INTEGER');
   });
});
