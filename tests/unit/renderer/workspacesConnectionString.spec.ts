import { ConnectionParams } from 'common/interfaces/antares';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useWorkspacesStore } from '../../../src/renderer/stores/workspaces';

const saved = vi.hoisted(() => ({ tabs: {} as Record<string, unknown>, connection: null as ConnectionParams }));

vi.mock('electron-store', () => ({
   default: class {
      get (key: string, fallback?: unknown) {
         return saved.tabs[key] ?? fallback;
      }

      set (key: string, value: unknown) {
         saved.tabs[key] = JSON.parse(JSON.stringify(value));
      }
   }
}));
vi.mock('@/ipc-api/Connection', () => ({ default: { connect: async () => ({ status: 'success', response: [] as unknown[] }), disconnect: vi.fn() } }));
vi.mock('@/ipc-api/Schema', () => {
   const answer = async (): Promise<unknown> => ({ status: 'success', response: [] });
   return { default: { getVersion: async () => ({ status: 'success', response: { name: 'PostgreSQL', number: '18.0' } }), getCollations: answer, getDefaultCollation: answer, getEngines: answer } };
});
vi.mock('@/ipc-api/Users', () => ({ default: { getUsers: async () => ({ status: 'success', response: [] as unknown[] }) } }));
vi.mock('@/ipc-api/Databases', () => ({ default: {} }));
vi.mock('@/stores/connections', () => ({
   useConnectionsStore: () => ({
      lastConnections: [] as unknown[],
      updateLastConnection: vi.fn(),
      getConnectionByUid: () => saved.connection,
      editConnection: (connection: ConnectionParams) => {
         saved.connection = connection;
      }
   })
}));
vi.mock('@/stores/notifications', () => ({ useNotificationsStore: () => ({ addNotification: vi.fn() }) }));
vi.mock('@/stores/settings', () => ({ useSettingsStore: () => ({ restoreTabs: true }) }));
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key, locale: 'en-US' } } }));

const tab = (uid: string, database: string) => ({ uid, index: 1, type: 'data', database, schema: 'public', elementName: uid });

const connect = async (more: Partial<ConnectionParams> = {}) => {
   setActivePinia(createPinia());
   const store = useWorkspacesStore();
   store.addWorkspace('a');
   await store.connectWorkspace({ ...saved.connection, ...more });
   return store.getWorkspace('a');
};

describe('database of a connection with a connection string', () => {
   beforeEach(() => {
      saved.tabs = { a: [tab('orders', 'postgres'), tab('other', 'archive')] };
      saved.connection = {
         uid: 'a', client: 'pg', database: 'postgres', connString: 'postgres://db/shop', favorites: [{ schema: 'public', name: 'orders', type: 'table', database: 'postgres' }]
      } as unknown as ConnectionParams;
   });

   it('is the one of the string', async () => {
      expect((await connect()).database).toBe('shop');
   });

   it('takes along the tabs and the favorites saved with the one of the form', async () => {
      const workspace = await connect();
      expect(workspace.tabs.map(({ database }) => database)).toEqual(['shop', 'archive']);
      expect(workspace.selectedTab).toBe('orders');
      expect(saved.tabs.a).toMatchObject([{ database: 'shop' }, { database: 'archive' }]);
      expect(saved.connection.favorites).toMatchObject([{ database: 'shop' }]);
   });

   it('does it only once: later the other database can have tabs of its own', async () => {
      await connect();
      saved.tabs.a = [tab('mine', 'postgres')];
      expect((await connect()).tabs.map(({ database }) => database)).toEqual(['postgres']);
   });

   it('is the one chosen later, after a switch', async () => {
      await connect();
      expect((await connect({ database: 'archive', isDatabaseSwitched: true })).database).toBe('archive');
   });

   it('is the one of the form without a string, or when the string has none', async () => {
      for (const connString of ['', 'postgres://db']) {
         saved.connection.connString = connString;
         const workspace = await connect();
         expect(workspace.database).toBe('postgres');
         expect(workspace.tabs.map(({ database }) => database)).toEqual(['postgres', 'archive']);
      }
   });
});
