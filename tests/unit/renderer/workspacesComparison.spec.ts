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

describe('schema comparison tab', () => {
   const comparison = { source: { uid: 'w1', schema: 'shop' }, target: { uid: 'w2', schema: 'shop' }, options: { columnOrder: false, comments: true, collation: false, definer: false, tableOptions: false } };
   let store: ReturnType<typeof useWorkspacesStore>;

   beforeEach(() => {
      saved.clear();
      setActivePinia(createPinia());
      store = useWorkspacesStore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      store.workspaces = [{ uid: 'w1', tabs: [], breadcrumbs: {} } as any];
   });

   it('is one for each schema, and is opened again with its choices', () => {
      const open = (schema: string) => store.newTab({ uid: 'w1', schema, elementName: schema, elementType: 'schema', type: 'schema-diff' });
      open('shop');
      const [tab] = store.workspaces[0].tabs;
      store.updateTabComparison({ uid: 'w1', tab: tab.uid, comparison });
      open('blog');
      open('shop');
      expect(store.workspaces[0].tabs.map(({ schema }) => schema)).toEqual(['shop', 'blog']);
      expect(store.workspaces[0].selectedTab).toBe(tab.uid);
      expect(store.workspaces[0].tabs[0].comparison).toEqual(comparison);
   });

   it('is saved with what was chosen', () => {
      store.newTab({ uid: 'w1', schema: 'shop', elementName: 'shop', elementType: 'schema', type: 'schema-diff' });
      store.updateTabComparison({ uid: 'w1', tab: store.workspaces[0].tabs[0].uid, comparison });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((saved.get('w1') as any[])[0]).toMatchObject({ type: 'schema-diff', comparison });
   });
});
