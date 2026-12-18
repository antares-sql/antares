import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addClosedTab, closedTab, isSameElement, MAX_CLOSED_TABS } from '../../../src/renderer/libs/closedTabs';
import { useWorkspacesStore, WorkspaceTab } from '../../../src/renderer/stores/workspaces';

const saved = vi.hoisted(() => new Map<string, unknown>());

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

const query = (uid: string, content = `SELECT '${uid}'`): WorkspaceTab => ({ uid, type: 'query', content, index: 1, schema: 'public' });
const table = (uid: string, elementName: string, type = 'data'): WorkspaceTab => ({ uid, type, schema: 'public', elementName, elementType: 'table', database: 'db' });

describe('closedTab', () => {
   it('keeps nothing of new elements', () => {
      expect(closedTab({ uid: 'a', type: 'new-table', elementType: 'table' })).toBeNull();
   });

   it('does not run the query again, nor gives it back to the AI agent', () => {
      expect(closedTab({ ...query('a'), autorun: true, isChanged: true, group: 1, ai: { access: true } }))
         .toEqual({ ...query('a'), autorun: false, isChanged: false });
   });

   it('makes temporary tabs permanent', () => {
      expect(closedTab(table('a', 'actor', 'temp-data')).type).toBe('data');
      expect(closedTab(table('a', 'f', 'temp-function-props')).type).toBe('function-props');
   });
});

describe('addClosedTab', () => {
   it('puts the newest first, up to the limit', () => {
      let closed: WorkspaceTab[] = [];
      for (let i = 0; i < MAX_CLOSED_TABS + 3; i++) closed = addClosedTab(closed, query(`q${i}`));
      expect(closed).toHaveLength(MAX_CLOSED_TABS);
      expect(closed[0].uid).toBe(`q${MAX_CLOSED_TABS + 2}`);
   });

   it('lists an element once, its data and settings apart', () => {
      const closed = [table('a', 'actor'), table('b', 'film'), table('c', 'actor', 'table-props'), table('d', 'actor', 'temp-data')]
         .reduce<WorkspaceTab[]>(addClosedTab, []);
      expect(closed.map(tab => tab.uid)).toEqual(['d', 'c', 'b']);
      expect(isSameElement(query('a', 'x'), query('b', 'x'))).toBe(false);
   });
});

describe('closed tabs of a workspace', () => {
   let store: ReturnType<typeof useWorkspacesStore>;

   const open = (...tabs: WorkspaceTab[]) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      store.workspaces = [{ uid: 'w1', tabs, selectedTab: tabs[0]?.uid, database: 'db', customizations: { database: true }, breadcrumbs: {} } as any];
   };
   const uids = () => store.getClosedTabs('w1').map((tab: WorkspaceTab) => tab.uid);
   const tabs = () => store.workspaces[0].tabs;

   beforeEach(() => {
      saved.clear();
      setActivePinia(createPinia());
      store = useWorkspacesStore();
   });

   it('opens the last closed tab again with its content, and selects it', () => {
      open(query('a'), { ...table('b', 'actor'), tableState: { hiddenColumns: ['x'] } });
      store.closeTab({ uid: 'w1', tab: 'a' });
      store.closeTab({ uid: 'w1', tab: 'b' });
      expect(tabs()).toEqual([]);

      store.reopenTab({ uid: 'w1' });
      expect(tabs()).toHaveLength(1);
      expect(tabs()[0]).toMatchObject({ type: 'data', elementName: 'actor', tableState: { hiddenColumns: ['x'] } });
      expect(tabs()[0].uid).not.toBe('b');
      expect(store.workspaces[0].selectedTab).toBe(tabs()[0].uid);
      expect(saved.get('w1')).toHaveLength(1);
      expect(uids()).toEqual(['a']);

      store.reopenTab({ uid: 'w1', tab: 'a' });
      expect(tabs()[1]).toMatchObject({ type: 'query', content: 'SELECT \'a\'', index: 1 });
      expect(uids()).toEqual([]);
      store.reopenTab({ uid: 'w1' }); // nothing left
      expect(tabs()).toHaveLength(2);
   });

   it('removeTab leaves no closed tab', () => {
      open(query('a'));
      store.removeTab({ uid: 'w1', tab: 'a' });
      expect(uids()).toEqual([]);
   });

   it('is never saved', () => {
      open(query('a'), query('b'));
      store.closeTab({ uid: 'w1', tab: 'a' });
      expect(JSON.stringify([...saved])).not.toContain('SELECT \'a\'');
   });

   it('keeps the text typed just before closing, saved by the editor after it', () => {
      open(query('a', 'SELECT 1'));
      store.closeTab({ uid: 'w1', tab: 'a' });
      store.updateTabContent({ uid: 'w1', tab: 'a', type: 'query', schema: 'public', content: 'SELECT 12' });
      expect(store.getClosedTabs('w1')[0].content).toBe('SELECT 12');
      expect(tabs()).toEqual([]);
   });

   it('lists an empty query only if its text arrives after closing', () => {
      open(query('a', ''), query('b', ' \n '), { ...query('c', ''), filePath: '/c.sql' });
      store.closeTab({ uid: 'w1', tab: 'c' });
      store.closeTab({ uid: 'w1', tab: 'a' });
      expect(uids()).toEqual(['c']);
      store.updateTabContent({ uid: 'w1', tab: 'a', type: 'query', schema: 'public', content: 'SELECT 1' });
      expect(uids()).toEqual(['a', 'c']);
      store.closeTab({ uid: 'w1', tab: 'b' });
      expect(uids()).toEqual(['a', 'c']);
   });

   it('follows renamed elements and forgets dropped ones', () => {
      open(table('a', 'actor'), table('b', 'film'));
      store.closeTab({ uid: 'w1', tab: 'a' });
      store.closeTab({ uid: 'w1', tab: 'b' });
      store.renameTabs({ uid: 'w1', schema: 'public', elementName: 'actor', elementNewName: 'actors' });
      store.removeTabs({ uid: 'w1', schema: 'public', elementName: 'film', elementType: 'table' });
      expect(store.getClosedTabs('w1').map((tab: WorkspaceTab) => tab.elementName)).toEqual(['actors']);
   });

   it('hides elements of other databases and the ones open again', () => {
      open(table('a', 'actor'), { ...table('b', 'film'), database: 'other' }, query('c'));
      for (const tab of ['a', 'b', 'c']) store.closeTab({ uid: 'w1', tab });
      expect(uids()).toEqual(['c', 'a']);
      open(table('d', 'actor', 'temp-data'));
      expect(uids()).toEqual(['c']);
   });

   it('opens in the group asked, or in the one in use', () => {
      open(query('a'), query('b'), { ...query('c'), group: 1 }, { ...query('d'), group: 1 });
      store.closeTab({ uid: 'w1', tab: 'b' });
      store.closeTab({ uid: 'w1', tab: 'd' });
      store.reopenTab({ uid: 'w1', group: 1 });
      store.selectTab({ uid: 'w1', tab: 'a' });
      store.reopenTab({ uid: 'w1' });
      expect(tabs().map(tab => `${tab.content}:${tab.group ?? 0}`)).toEqual(['SELECT \'a\':0', 'SELECT \'c\':1', 'SELECT \'d\':1', 'SELECT \'b\':0']);
   });
});
