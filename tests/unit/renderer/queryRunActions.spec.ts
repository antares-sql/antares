/** The ways to run a query, the same in the Run button menu and in the context menu of the editor */
import { describe, expect, it } from 'vitest';

import { isQueryRunItemEnabled, queryRunItems } from '../../../src/renderer/libs/queryRunActions';

describe('query run items', () => {
   it('offers "Explain query" only where the engine explains, after a separator', () => {
      expect(queryRunItems({ hasSelection: false, hasQueryAtCursor: true, canExplain: false }).map(i => i.action)).toEqual(['run-selection', 'run-at-cursor']);
      const items = queryRunItems({ hasSelection: false, hasQueryAtCursor: true, canExplain: true });
      expect(items.map(i => i.action)).toEqual(['run-selection', 'run-at-cursor', 'explain']);
      expect(items[2].separated).toBe(true);
   });

   it('enables each item when there is something for it', () => {
      const [selection, cursor, explain] = queryRunItems({ hasSelection: false, hasQueryAtCursor: false, canExplain: true });
      const none = { hasSelection: false, hasQueryAtCursor: false, canExplain: true };
      expect([selection, cursor, explain].map(i => isQueryRunItemEnabled(i, none))).toEqual([false, false, false]);
      const atCursor = { ...none, hasQueryAtCursor: true };
      expect([selection, cursor, explain].map(i => isQueryRunItemEnabled(i, atCursor))).toEqual([false, true, true]);
      const selected = { ...none, hasSelection: true };
      expect([selection, cursor, explain].map(i => isQueryRunItemEnabled(i, selected))).toEqual([true, false, true]);
   });
});
