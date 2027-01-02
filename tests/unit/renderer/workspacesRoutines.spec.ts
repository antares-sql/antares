import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useWorkspacesStore } from '../../../src/renderer/stores/workspaces';

const saved = vi.hoisted(() => new Map<string, unknown>());

// In-memory electron-store: the tabs the store persists end up in `saved`
vi.mock('electron-store', () => ({
   default: class {
      get (key: string, fallback?: unknown) {
         return saved.has(key) ? saved.get(key) : fallback;
      }

      set (key: string, value: unknown) {
         saved.set(key, JSON.parse(JSON.stringify(value)));
      }

      delete (key: string) {
         saved.delete(key);
      }
   }
}));
vi.mock('@/ipc-api/Connection', () => ({ default: {} }));
vi.mock('@/ipc-api/Schema', () => ({ default: {} }));
vi.mock('@/ipc-api/Users', () => ({ default: {} }));
vi.mock('@/stores/connections', () => ({ useConnectionsStore: () => ({}) }));
vi.mock('@/stores/notifications', () => ({ useNotificationsStore: () => ({ addNotification: vi.fn() }) }));
vi.mock('@/stores/settings', () => ({ useSettingsStore: () => ({ restoreTabs: true }) }));
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key, locale: 'en-US' } } }));

describe('tabs of the routines with the same name', () => {
   const over = { uid: 'w1', schema: 'public', elementName: 'over', elementType: 'function' };
   let store: ReturnType<typeof useWorkspacesStore>;
   const open = (overload?: string, type = 'function-props') => store.newTab({ ...over, overload, type });
   const shown = () => store.getWorkspace('w1').tabs.map(({ elementName, overload, type }) => [elementName, overload, type]);

   beforeEach(() => {
      saved.clear();
      setActivePinia(createPinia());
      store = useWorkspacesStore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      store.workspaces = [{ uid: 'w1', tabs: [], breadcrumbs: {} } as any];
   });

   it('each one has its own', () => {
      for (const overload of ['integer', 'text', 'integer', '']) open(overload);
      expect(shown()).toEqual([['over', 'integer', 'function-props'], ['over', 'text', 'function-props'], ['over', '', 'function-props']]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((saved.get('w1') as any[]).map(tab => tab.overload)).toEqual(['integer', 'text', '']);
   });

   it('the temporary one is reused, and kept with its changes', () => {
      open('integer', 'temp-function-props');
      open('text', 'temp-function-props');
      expect(shown()).toEqual([['over', 'text', 'temp-function-props']]);
      store.setUnsavedChanges({ uid: 'w1', tUid: store.getWorkspace('w1').tabs[0].uid, isChanged: true });
      open('integer', 'temp-function-props');
      expect(shown()).toEqual([['over', 'text', 'function-props'], ['over', 'integer', 'temp-function-props']]);
   });

   it('only the one that changes is renamed or closed', () => {
      open('integer');
      open('text');
      store.newTab({ ...over, elementType: 'routine', type: 'routine-props', overload: 'integer' });
      store.renameTabs({ ...over, elementNewName: 'other', overload: 'integer' });
      expect(shown()).toEqual([['other', undefined, 'function-props'], ['over', 'text', 'function-props'], ['over', 'integer', 'routine-props']]);
      store.renameTabs({ ...over, elementNewName: 'over', overload: 'text', newOverload: 'bigint' });
      store.removeTabs({ ...over, overload: 'text' });
      expect(shown()).toHaveLength(3);
      store.removeTabs({ ...over, overload: 'bigint' });
      expect(shown()).toEqual([['other', undefined, 'function-props'], ['over', 'integer', 'routine-props']]);
   });
});
