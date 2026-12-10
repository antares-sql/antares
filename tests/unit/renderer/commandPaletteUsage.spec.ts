import { describe, expect, it } from 'vitest';

import { frecency, HALF_LIFE_MS, MAX_USAGE_ENTRIES, recordUse, UsageMap } from '@/libs/commandPalette/usage';

describe('command palette usage ranking', () => {
   it('recordUse increments the count and sets the last use', () => {
      const once = recordUse({}, 'command:open-settings', 1000);
      expect(once['command:open-settings']).toEqual({ count: 1, lastUsed: 1000 });

      const twice = recordUse(once, 'command:open-settings', 2000);
      expect(twice['command:open-settings']).toEqual({ count: 2, lastUsed: 2000 });
      expect(once['command:open-settings'].count).toBe(1); // not mutated
   });

   it('frecency halves after a week', () => {
      expect(frecency({ count: 4, lastUsed: 0 }, 0)).toBe(4);
      expect(frecency({ count: 4, lastUsed: 0 }, HALF_LIFE_MS)).toBe(2);
   });

   it('never used items have frecency 0', () => {
      expect(frecency(undefined, 1000)).toBe(0);
   });

   it('keeps at most 500 entries, dropping the least used', () => {
      expect(MAX_USAGE_ENTRIES).toBe(500);
      const map: UsageMap = {};
      for (let i = 0; i < MAX_USAGE_ENTRIES; i++) map[`item:${i}`] = { count: 10, lastUsed: 0 };
      map['item:rare'] = { count: 1, lastUsed: 0 };

      const result = recordUse(map, 'item:new', 0);
      expect(Object.keys(result)).toHaveLength(MAX_USAGE_ENTRIES);
      expect(result['item:new']).toBeDefined();
      expect(result['item:rare']).toBeUndefined();
   });
});
