import { describe, expect, it } from 'vitest';

import { MIN_THUMB, scrollThumb, thumbDragScroll } from '@/libs/scrollThumb';

describe('scrollThumb', () => {
   it('has no thumb when everything fits, also with a rounded pixel of difference', () => {
      expect(scrollThumb({ scrollWidth: 400, clientWidth: 400, scrollLeft: 0 })).toBeNull();
      expect(scrollThumb({ scrollWidth: 401, clientWidth: 400, scrollLeft: 0 })).toBeNull();
      expect(scrollThumb({ scrollWidth: 0, clientWidth: 0, scrollLeft: 0 })).toBeNull();
   });

   it('is as large as the part in sight and goes from edge to edge', () => {
      expect(scrollThumb({ scrollWidth: 800, clientWidth: 400, scrollLeft: 0 })).toEqual({ size: 200, offset: 0 });
      expect(scrollThumb({ scrollWidth: 800, clientWidth: 400, scrollLeft: 200 })).toEqual({ size: 200, offset: 100 });
      expect(scrollThumb({ scrollWidth: 800, clientWidth: 400, scrollLeft: 400 })).toEqual({ size: 200, offset: 200 });
   });

   it('measures from the right edge in RTL, where scrollLeft is negative', () => {
      expect(scrollThumb({ scrollWidth: 800, clientWidth: 400, scrollLeft: -400 })).toEqual({ size: 200, offset: 200 });
   });

   it('stays large enough to be grabbed', () => {
      expect(scrollThumb({ scrollWidth: 40000, clientWidth: 400, scrollLeft: 39600 })).toEqual({ size: MIN_THUMB, offset: 400 - MIN_THUMB });
   });
});

describe('thumbDragScroll', () => {
   it('scrolls everything when the thumb crosses its whole track', () => {
      expect(thumbDragScroll(200, { scrollWidth: 800, clientWidth: 400, scrollLeft: 0 })).toBe(400);
      expect(thumbDragScroll(-100, { scrollWidth: 800, clientWidth: 400, scrollLeft: 0 })).toBe(-200);
   });

   it('does nothing when everything fits', () => {
      expect(thumbDragScroll(50, { scrollWidth: 400, clientWidth: 400, scrollLeft: 0 })).toBe(0);
   });
});
