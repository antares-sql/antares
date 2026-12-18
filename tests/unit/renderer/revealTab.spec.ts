import { describe, expect, it } from 'vitest';

import { revealDelta } from '@/libs/revealTab';

const bar = { left: 100, right: 500 };

describe('revealDelta', () => {
   it('leaves a tab already in sight where it is', () => {
      expect(revealDelta(bar, { left: 200, right: 300 })).toBe(0);
   });

   it('scrolls back to a tab hidden on the left, with a margin so its neighbour peeks out', () => {
      expect(revealDelta(bar, { left: 40, right: 140 })).toBe(40 - 100 - 24);
   });

   it('scrolls forward to a tab hidden on the right, with the same margin', () => {
      expect(revealDelta(bar, { left: 450, right: 560 })).toBe(560 - 500 + 24);
   });

   it('does not count the part of the bar covered by a fixed element (the tools menu)', () => {
      expect(revealDelta(bar, { left: 120, right: 200 }, [{ left: 100, right: 156 }])).toBe(120 - 156 - 24);
      // Covering the right edge, as in right-to-left layouts
      expect(revealDelta(bar, { left: 400, right: 470 }, [{ left: 444, right: 500 }])).toBe(470 - 444 + 24);
      // An element in the middle of the bar covers nothing
      expect(revealDelta(bar, { left: 200, right: 300 }, [{ left: 250, right: 280 }])).toBe(0);
   });

   it('reveals tabs between two covered edges (tools menu and new tab button)', () => {
      const covers = [{ left: 100, right: 156 }, { left: 460, right: 500 }];
      expect(revealDelta(bar, { left: 200, right: 300 }, covers)).toBe(0);
      expect(revealDelta(bar, { left: 120, right: 200 }, covers)).toBe(120 - 156 - 24);
      expect(revealDelta(bar, { left: 400, right: 480 }, covers)).toBe(480 - 460 + 24);
   });

   it('shows the start of a tab wider than the bar', () => {
      expect(revealDelta(bar, { left: 300, right: 900 })).toBe(300 - 100 - 24);
   });
});
