import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChartConfig } from '../../../src/common/interfaces/charts';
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

const chart: ChartConfig = { v: 1, type: 'line', x: 'mese', y: ['totale'] };

describe('chart state of the query tabs', () => {
   let store: ReturnType<typeof useWorkspacesStore>;

   beforeEach(() => {
      saved.clear();
      setActivePinia(createPinia());
      store = useWorkspacesStore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      store.workspaces = [{ uid: 'w1', tabs: [{ uid: 't1', type: 'query', content: 'SELECT 1' }], breadcrumbs: {} } as any];
   });

   const tab = (uid = 't1') => store.workspaces[0].tabs.find(t => t.uid === uid);
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const savedTab = (uid = 't1') => (saved.get('w1') as any[]).find(t => t.uid === uid);

   it('updateTabChart stores chart and view, and saves them with the tab', () => {
      store.updateTabChart({ uid: 'w1', tab: 't1', chart, resultView: 'chart' });
      expect(tab()).toMatchObject({ chart, resultView: 'chart' });
      expect(savedTab()).toMatchObject({ chart, resultView: 'chart' });
   });

   it('updateTabChart changes only what it is given; null removes the chart', () => {
      store.updateTabChart({ uid: 'w1', tab: 't1', chart, resultView: 'chart' });
      store.updateTabChart({ uid: 'w1', tab: 't1', resultView: 'grid' });
      expect(tab()).toMatchObject({ chart, resultView: 'grid' });
      store.updateTabChart({ uid: 'w1', tab: 't1', chart: null });
      expect(tab().chart).toBeUndefined();
      expect(savedTab().chart).toBeUndefined();
   });

   it('a new query tab can be born with a chart', () => {
      store.newTab({ uid: 'w1', type: 'query', content: 'SELECT 2', chart });
      expect(store.workspaces[0].tabs[1].chart).toEqual(chart);
      // A saved query with a chart shows it as soon as it runs
      expect(store.workspaces[0].tabs[1].resultView).toBe('chart');
   });

   it('replacing the content with a chart shows the chart, without one the grid', () => {
      store.updateTabContent({ uid: 'w1', tab: 't1', type: 'query', content: 'SELECT 6', chart });
      expect(tab().resultView).toBe('chart');
      store.updateTabContent({ uid: 'w1', tab: 't1', type: 'query', content: 'SELECT 7', chart: null });
      expect(tab().resultView).toBe('grid');
   });

   it('updateTabContent replaces the chart when given, keeps it otherwise', () => {
      store.updateTabChart({ uid: 'w1', tab: 't1', chart });
      store.updateTabContent({ uid: 'w1', tab: 't1', type: 'query', content: 'SELECT 3' });
      expect(tab().chart).toEqual(chart);

      const other: ChartConfig = { ...chart, type: 'bar' };
      store.updateTabContent({ uid: 'w1', tab: 't1', type: 'query', content: 'SELECT 4', chart: other });
      expect(tab().chart).toEqual(other);

      store.updateTabContent({ uid: 'w1', tab: 't1', type: 'query', content: 'SELECT 5', chart: null });
      expect(tab().chart).toBeUndefined();
   });
});
