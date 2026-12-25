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

   it('gives the views the type saved wrong by the previous versions', () => {
      const restored = restoreTabs([
         { uid: 'a', type: 'view-props', elementType: 'table' },
         { uid: 'b', type: 'materialized-view-props', elementType: 'table' },
         { uid: 'c', type: 'table-props', elementType: 'table' }
      ]);

      expect(restored.map(tab => tab.elementType)).toEqual(['view', 'materializedView', 'table']);
   });

   it('keeps the tab groups valid', () => {
      // Only the second group left (e.g. the first one was emptied): the tabs move back to the first
      expect(restoreTabs([{ uid: 'a', group: 1 }])).toEqual([{ uid: 'a' }]);
   });
});
