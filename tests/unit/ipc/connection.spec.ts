/**
 * connection handlers: clients that fail half way (connected but no ping or structure) must be closed,
 * otherwise their pool and SSH tunnel stay open until the app quits.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import connection from '../../../src/main/ipc-handlers/connection';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { fakeIpc } from '../../helpers/fakeIpc';

interface FakeClient {
   connect: ReturnType<typeof vi.fn>;
   ping: ReturnType<typeof vi.fn>;
   loadServerVersion: ReturnType<typeof vi.fn>;
   getStructure: ReturnType<typeof vi.fn>;
   destroy: ReturnType<typeof vi.fn>;
}

const created: FakeClient[] = [];
let behaviour: Partial<Record<keyof FakeClient, () => unknown>> = {};

vi.mock('../../../src/main/libs/db/EngineRegistry', () => ({
   createClient: () => {
      const client: FakeClient = {
         connect: vi.fn(async () => behaviour.connect?.()),
         ping: vi.fn(async () => behaviour.ping?.()),
         loadServerVersion: vi.fn(async () => null),
         getStructure: vi.fn(async () => behaviour.getStructure ? behaviour.getStructure() : []),
         destroy: vi.fn()
      };
      created.push(client);
      return client;
   }
}));

const conn = { uid: 'w1', client: 'mysql', host: 'localhost', port: 3306, user: 'u', password: 'p' };

function setup () {
   const connections: Record<string, DatabaseClient> = {};
   const onDisconnect = vi.fn();
   const ipc = fakeIpc();
   connection(connections, ipc.ipc, onDisconnect);
   return { connections, onDisconnect, ipc };
}

beforeEach(() => {
   created.length = 0;
   behaviour = {};
});

describe('test-connection', () => {
   it('closes the client when the ping fails', async () => {
      behaviour.ping = () => {
         throw new Error('no ping');
      };
      const { ipc } = setup();
      await expect(ipc.invoke('test-connection', conn)).resolves.toEqual({ status: 'error', response: 'Error: no ping' });
      expect(created[0].destroy).toHaveBeenCalledTimes(1);
   });

   it('closes the client when connecting fails', async () => {
      behaviour.connect = () => {
         throw new Error('refused');
      };
      const { ipc } = setup();
      await ipc.invoke('test-connection', conn);
      expect(created[0].destroy).toHaveBeenCalledTimes(1);
   });

   it('closes the client after a successful test', async () => {
      const { ipc } = setup();
      await expect(ipc.invoke('test-connection', conn)).resolves.toEqual({ status: 'success' });
      expect(created[0].destroy).toHaveBeenCalledTimes(1);
   });
});

describe('connect', () => {
   it('keeps the client when connected', async () => {
      const { ipc, connections } = setup();
      await expect(ipc.invoke('connect', conn)).resolves.toEqual({ status: 'success', response: [] });
      expect(connections.w1).toBe(created[0]);
      expect(created[0].destroy).not.toHaveBeenCalled();
   });

   it('closes the client when the structure cannot be read', async () => {
      behaviour.getStructure = () => {
         throw new Error('no structure');
      };
      const { ipc, connections } = setup();
      await expect(ipc.invoke('connect', conn)).resolves.toEqual({ status: 'error', response: 'Error: no structure' });
      expect(created[0].destroy).toHaveBeenCalledTimes(1);
      expect(connections.w1).toBeUndefined();
   });

   it('a failed reconnection leaves the connected client alone', async () => {
      const { ipc, connections } = setup();
      await ipc.invoke('connect', conn);
      behaviour.getStructure = () => {
         throw new Error('no structure');
      };
      await ipc.invoke('connect', conn);
      expect(connections.w1).toBe(created[0]);
      expect(created[0].destroy).not.toHaveBeenCalled();
      expect(created[1].destroy).toHaveBeenCalledTimes(1);
   });

   it('closes the client it replaces and ends what used it', async () => {
      const { ipc, connections, onDisconnect } = setup();
      await ipc.invoke('connect', conn);
      await ipc.invoke('connect', conn);
      expect(connections.w1).toBe(created[1]);
      expect(created[0].destroy).toHaveBeenCalledTimes(1);
      expect(onDisconnect).toHaveBeenCalledWith('w1');
   });
});

describe('disconnect', () => {
   it('closes and forgets the client', async () => {
      const { ipc, connections, onDisconnect } = setup();
      await ipc.invoke('connect', conn);
      await expect(ipc.invoke('disconnect', 'w1')).resolves.toBeUndefined();
      expect(created[0].destroy).toHaveBeenCalledTimes(1);
      expect(connections.w1).toBeUndefined();
      expect(onDisconnect).toHaveBeenCalledWith('w1');
   });

   it('ignores workspaces that are not connected', async () => {
      const { ipc, onDisconnect } = setup();
      await expect(ipc.invoke('disconnect', 'nope')).resolves.toBeUndefined();
      expect(onDisconnect).not.toHaveBeenCalled();
   });
});
