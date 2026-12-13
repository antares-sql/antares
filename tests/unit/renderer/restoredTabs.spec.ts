import { describe, expect, it } from 'vitest';

import { restoreTabs } from '@/libs/restoredTabs';

describe('restoreTabs', () => {
   it('does not run again the queries of tabs opened to run them', () => {
      // e.g. "Run routine" opens `CALL proc()` with autorun: restarting the app must not call it again
      const restored = restoreTabs([
         { uid: 'a', type: 'query', content: 'CALL proc()', autorun: true },
         { uid: 'b', type: 'query', content: 'SELECT 1', autorun: false }
      ]);

      expect(restored.map(tab => tab.autorun)).toEqual([false, false]);
      expect(restored.map(tab => tab.content)).toEqual(['CALL proc()', 'SELECT 1']);
   });

   it('keeps the tab groups valid', () => {
      // Only the second group left (e.g. the first one was emptied): the tabs move back to the first
      expect(restoreTabs([{ uid: 'a', group: 1 }])).toEqual([{ uid: 'a' }]);
   });
});
