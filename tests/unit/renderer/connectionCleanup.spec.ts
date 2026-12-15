import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHistoryStore } from '../../../src/renderer/stores/history';
import { ConnectionNote, useScratchpadStore } from '../../../src/renderer/stores/scratchpad';
import { useWorkspacesStore } from '../../../src/renderer/stores/workspaces';

const saved = vi.hoisted(() => new Map<string, unknown>());
const disconnect = vi.hoisted(() => vi.fn());
const connect = vi.hoisted(() => vi.fn());

// In-memory electron-store shared by every store (keys of the files don't clash here)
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
vi.mock('@/ipc-api/Connection', () => ({ default: { connect, disconnect } }));
vi.mock('@/ipc-api/Schema', () => ({ default: {} }));
vi.mock('@/ipc-api/Users', () => ({ default: {} }));
vi.mock('@/stores/connections', () => ({ useConnectionsStore: () => ({}) }));
vi.mock('@/stores/notifications', () => ({ useNotificationsStore: () => ({ addNotification: vi.fn() }) }));
vi.mock('@/stores/settings', () => ({ useSettingsStore: () => ({ restoreTabs: true, queryHistorySize: 100 }) }));
vi.mock('@/libs/debugNotes', () => ({ DEBUG_NOTE_PREFIX: 'NDEBUG', getDebugNotes: (): unknown[] => [] }));
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key, locale: 'en-US' } } }));

beforeEach(() => {
   saved.clear();
   disconnect.mockClear();
   connect.mockReset();
   setActivePinia(createPinia());
});

describe('data of a deleted connection', () => {
   it('removing a workspace closes its open connection and deletes its saved tabs', () => {
      saved.set('w1', [{ uid: 't1', type: 'query', content: 'SELECT 1' }]);
      saved.set('w2', [{ uid: 't2', type: 'query', content: 'SELECT 2' }]);
      const store = useWorkspacesStore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      store.workspaces = [{ uid: 'w1', connectionStatus: 'connected', tabs: [] } as any];
      store.selectedWorkspace = 'w1';

      store.removeWorkspace('w1');

      expect(disconnect).toHaveBeenCalledWith('w1');
      expect(store.workspaces).toEqual([]);
      expect(store.selectedWorkspace).toBe('NEW');
      expect(saved.has('w1')).toBe(false);
      expect(saved.has('w2')).toBe(true);
   });

   it('a connection deleted while connecting is closed once main has opened it', async () => {
      let opened: (r: unknown) => void;
      connect.mockReturnValue(new Promise(resolve => {
         opened = resolve;
      }));
      const store = useWorkspacesStore();
      store.addWorkspace('w1');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const connecting = store.connectWorkspace({ uid: 'w1', client: 'sqlite' } as any);

      store.removeWorkspace('w1');
      expect(disconnect).not.toHaveBeenCalled(); // main has no client yet
      opened({ status: 'success', response: [] });

      await expect(connecting).resolves.toBe(false);
      expect(disconnect).toHaveBeenCalledWith('w1');
      expect(store.workspaces).toEqual([]);
   });

   it('a disconnected workspace is removed without calling main', () => {
      const store = useWorkspacesStore();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      store.workspaces = [{ uid: 'w1', connectionStatus: 'disconnected', tabs: [] } as any];
      store.removeWorkspace('w1');
      expect(disconnect).not.toHaveBeenCalled();
   });

   it('only the history of the deleted connection goes away', () => {
      const store = useHistoryStore();
      store.saveHistory({ uid: 'w1', query: 'SELECT 1', schema: null, tabUid: 't1' });
      store.saveHistory({ uid: 'w2', query: 'SELECT 2', schema: null, tabUid: 't2' });

      store.deleteWorkspaceHistory('w1');

      expect(store.getHistoryByWorkspace('w1')).toBeUndefined();
      expect(Object.keys(saved.get('history') as object)).toEqual(['w2']);
   });

   it('notes of the deleted connection are kept, for all connections', () => {
      const note = (uid: string, cUid: string | null): ConnectionNote =>
         ({ uid, cUid, isArchived: false, type: 'note', note: uid, date: new Date(0) });
      const store = useScratchpadStore();
      store.changeNotes([note('n1', 'w1'), note('n2', 'w2'), note('n3', null)]);

      store.unlinkConnection('w1');

      expect((saved.get('connectionNotes') as ConnectionNote[]).map(n => [n.uid, n.cUid]))
         .toEqual([['n1', null], ['n2', 'w2'], ['n3', null]]);
   });
});
