import { describe, expect, it } from 'vitest';

import { getAiPanelWidth, getExplorebarWidth, getTabGroupsRatio } from '../../../src/renderer/libs/resizePanels';

describe('resize panels', () => {
   it('uses the opposite physical edges for explorer and AI panel in RTL', () => {
      const rect = { left: 100, right: 900, width: 800 };

      expect(getExplorebarWidth(500, rect, false)).toBe(400);
      expect(getExplorebarWidth(500, rect, true)).toBe(400);

      expect(getAiPanelWidth(500, rect, false)).toBe(400);
      expect(getAiPanelWidth(500, rect, true)).toBe(400);
   });

   it('keeps tab group ratios relative to the first group in each direction', () => {
      const rect = { left: 100, right: 900, width: 800 };

      expect(getTabGroupsRatio(500, rect, false)).toBe(0.5);
      expect(getTabGroupsRatio(500, rect, true)).toBe(0.5);
   });
});
