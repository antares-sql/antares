import { describe, expect, it } from 'vitest';

import { unproxifyRows } from '@/libs/unproxify';

describe('unproxifyRows', () => {
   it('keeps NaN and Infinity apart from NULL', () => {
      expect(unproxifyRows({ rows: [{ a: NaN, b: [1.5, Infinity, -Infinity, null], c: null, d: 'NaN' }] }))
         .toEqual({ rows: [{ a: 'NaN', b: [1.5, 'Infinity', '-Infinity', null], c: null, d: 'NaN' }] });
   });
});
