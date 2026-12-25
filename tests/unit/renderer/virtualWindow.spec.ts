import { describe, expect, it } from 'vitest';

import { isOutOfWindow, needsNewWindow, virtualWindow } from '@/libs/virtualWindow';

const view = (scrolledItems: number, more = {}) => ({ scrollTop: scrolledItems * 20, visibleHeight: 200, itemHeight: 20, count: 1000, offset: 15, ...more });

describe('window of a virtual list', () => {
   it('has the visible items and the offset on both sides', () => {
      expect(virtualWindow(view(100))).toEqual({ first: 85, last: 126 });
   });

   it('stops at the ends of the list', () => {
      expect(virtualWindow(view(0))).toEqual({ first: 0, last: 26 });
      expect(virtualWindow(view(990))).toEqual({ first: 975, last: 1000 });
      expect(virtualWindow(view(0, { count: 3 }))).toEqual({ first: 0, last: 3 });
      expect(virtualWindow(view(0, { count: 0 }))).toEqual({ first: 0, last: 0 });
   });

   it('shows the end of a list that got shorter than the scroll', () => {
      expect(virtualWindow(view(900, { count: 30 }))).toEqual({ first: 5, last: 30 });
   });

   it('is replaced only near its edges', () => {
      const rendered = virtualWindow(view(100));
      for (const items of [90, 95, 100, 105, 110]) expect(needsNewWindow(rendered, view(items)), `${items}`).toBe(false);
      for (const items of [0, 89, 111, 500]) expect(needsNewWindow(rendered, view(items)), `${items}`).toBe(true);
   });

   it('tells a jump from a scroll', () => {
      const rendered = virtualWindow(view(100));
      expect(isOutOfWindow(rendered, view(100))).toBe(false);
      expect(isOutOfWindow(rendered, view(120))).toBe(false);
      expect(isOutOfWindow(rendered, view(126))).toBe(true);
      expect(isOutOfWindow(rendered, view(20))).toBe(true);
   });

   it('is not replaced again at the ends of the list', () => {
      expect(needsNewWindow(virtualWindow(view(0)), view(0))).toBe(false);
      expect(needsNewWindow(virtualWindow(view(990)), view(990))).toBe(false);
   });
});
