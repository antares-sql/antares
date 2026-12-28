import { describe, expect, it } from 'vitest';

import { parseReal } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLParsers';

describe('parseReal', () => {
   it('gives the shortest number of the same real', () => {
      expect(['0.100000001', '3.29999995', '1.00000001e-10', '16777216', '0.1', '-0.100000001'].map(parseReal))
         .toEqual([0.1, 3.3, 1e-10, 16777216, 0.1, -0.1]);
   });

   it('keeps every value of 32 bits', () => {
      for (let i = 1; i < 20000; i++) {
         const real = Math.fround(Math.sin(i) * 10 ** (i % 60 - 30));
         expect(Math.fround(parseReal(real.toPrecision(9)))).toBe(real);
      }
   });

   it('keeps the special values', () => {
      expect(['NaN', 'Infinity', '-Infinity', '0'].map(parseReal)).toEqual([NaN, Infinity, -Infinity, 0]);
   });
});
