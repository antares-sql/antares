import { describe, expect, it } from 'vitest';

import { exportableTotal, shownTotal } from '../../../src/renderer/libs/tableTotal';

const page = (page: number, rows: number, limit = 1000) => ({ page, rows, limit });

describe('shownTotal', () => {
   it('is not shown when the first page holds all the rows', () => {
      expect(shownTotal({ count: 20, type: 'exact' }, page(1, 20))).toBe(null);
      expect(shownTotal({ count: 1000, type: 'exact' }, page(1, 1000))).toBe(null);
      expect(shownTotal(null, page(1, 1000))).toBe(null);
   });

   it('is the count or the estimate', () => {
      for (const type of ['exact', 'estimate', 'more'] as const)
         expect(shownTotal({ count: 100000, type }, page(1, 1000))).toEqual({ count: 100000, type });
      expect(shownTotal({ count: 1020, type: 'exact' }, page(2, 20))).toEqual({ count: 1020, type: 'exact' });
   });

   it('is at least the rows read when the estimate is missing or too low', () => {
      expect(shownTotal({ count: 0, type: 'estimate' }, page(1, 1000))).toEqual({ count: 1000, type: 'atLeast' });
      expect(shownTotal({ count: 1500, type: 'estimate' }, page(3, 1000))).toEqual({ count: 3000, type: 'atLeast' });
   });

   it('says nothing on a page beyond the last one', () => {
      expect(shownTotal({ count: 0, type: 'estimate' }, page(9, 0))).toBe(null);
      expect(shownTotal({ count: 1500, type: 'exact' }, page(9, 0))).toEqual({ count: 1500, type: 'exact' });
   });
});

describe('exportableTotal', () => {
   it('is null when the page holds all the rows', () => {
      expect(exportableTotal(null, page(1, 20))).toBe(null);
      expect(exportableTotal({ count: 1000, type: 'exact' }, page(1, 1000))).toBe(null);
   });

   it('tells the estimates and the lower bounds', () => {
      expect(exportableTotal({ count: 5000, type: 'exact' }, page(1, 1000))).toEqual({ count: 5000, estimate: false, capped: false });
      expect(exportableTotal({ count: 5000, type: 'estimate' }, page(1, 1000))).toEqual({ count: 5000, estimate: true, capped: false });
      expect(exportableTotal({ count: 100000, type: 'more' }, page(1, 1000))).toEqual({ count: 100000, estimate: false, capped: true });
      expect(exportableTotal({ count: 0, type: 'estimate' }, page(1, 1000))).toEqual({ count: null, estimate: true, capped: false });
      expect(exportableTotal(null, page(1, 1000))).toEqual({ count: null, estimate: true, capped: false });
   });
});
