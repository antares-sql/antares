import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useWorkspacesStore } from '../../../src/renderer/stores/workspaces';

const connections = vi.hoisted(() => ({
   lastConnections: [] as { uid: string; time: number }[],
   updateLastConnection: vi.fn(),
   getConnectionByUid: vi.fn(),
   editConnection: vi.fn()
}));

vi.mock('electron-store', () => ({
   default: class {
      get (_: string, fallback?: unknown) {
         return fallback;
      }

      set () { /* nothing is saved */ }
   }
}));
vi.mock('@/ipc-api/Connection', () => ({ default: { connect: async () => ({ status: 'success', response: [] as unknown[] }), disconnect: vi.fn() } }));
vi.mock('@/ipc-api/Schema', () => {
   const answer = async (): Promise<unknown> => ({ status: 'success', response: [] });
   return { default: { getVersion: async () => ({ status: 'success', response: { name: 'PostgreSQL', number: '18.0' } }), getCollations: answer, getDefaultCollation: answer, getEngines: answer } };
});
vi.mock('@/ipc-api/Users', () => ({ default: { getUsers: async () => ({ status: 'success', response: [] as unknown[] }) } }));
vi.mock('@/ipc-api/Databases', () => ({ default: {} }));
vi.mock('@/stores/connections', () => ({ useConnectionsStore: () => connections }));
vi.mock('@/stores/notifications', () => ({ useNotificationsStore: () => ({ addNotification: vi.fn() }) }));
vi.mock('@/stores/settings', () => ({ useSettingsStore: () => ({ restoreTabs: false }) }));
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key, locale: 'en-US' } } }));

describe('last connection used', () => {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const connection = (uid: string) => ({ uid, client: 'pg' }) as any;
   const setup = () => {
      const store = useWorkspacesStore();
      for (const uid of ['a', 'b']) store.addWorkspace(uid);
      return store;
   };

   beforeEach(() => {
      setActivePinia(createPinia());
      connections.lastConnections = [{ uid: 'a', time: 1 }];
      connections.updateLastConnection.mockReset().mockImplementation((uid: string) => {
         connections.lastConnections.push({ uid, time: 2 });
      });
   });

   it('is the one opened by the user', async () => {
      await setup().connectWorkspace(connection('b'));
      expect(connections.updateLastConnection.mock.calls).toEqual([['b']]);
   });

   it('is not one opened by the app, that doesn\'t become the selected one either', async () => {
      const store = setup();
      expect(store.getSelected).toBe('a');
      await store.connectWorkspace(connection('b'), { isAutomatic: true });
      expect(store.getWorkspace('b').connectionStatus).toBe('connected');
      expect(connections.updateLastConnection).not.toHaveBeenCalled();
      expect(store.getSelected).toBe('a');
   });

   it('is one opened by the app once the user goes to it', async () => {
      const store = setup();
      await store.connectWorkspace(connection('b'), { isAutomatic: true });
      store.selectWorkspace('b');
      expect(connections.updateLastConnection.mock.calls).toEqual([['b']]);
      store.selectWorkspace('a');
      store.selectWorkspace('b');
      expect(connections.updateLastConnection).toHaveBeenCalledTimes(1);
   });

   it('is not one opened and closed by the app', async () => {
      const store = setup();
      await store.connectWorkspace(connection('b'), { isAutomatic: true });
      store.removeConnected('b');
      store.selectWorkspace('b');
      expect(connections.updateLastConnection).not.toHaveBeenCalled();
   });

   it('is one opened by the app where the user went while it was connecting', async () => {
      const store = setup();
      const connecting = store.connectWorkspace(connection('b'), { isAutomatic: true });
      store.selectWorkspace('b');
      await connecting;
      expect(connections.updateLastConnection.mock.calls).toEqual([['b']]);
   });
});
