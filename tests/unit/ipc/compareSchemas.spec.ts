/** `compare-schemas`: progress to the window, and a cancellation is an answer, not an error */
import { CheckRowsParams, CompareSchemasParams, MigrationParams, SnapshotPair } from 'common/interfaces/schemaDiff';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import schema from '../../../src/main/ipc-handlers/schema';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { ReadOptions } from '../../../src/main/libs/schemaDiff/readSchemas';
import { appEvent, fakeIpc, foreignEvent } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));

const compare = vi.hoisted(() => ({ run: null as null | ((params: unknown, options: unknown) => Promise<unknown>), clients: [] as unknown[] }));
vi.mock('../../../src/main/libs/schemaDiff/readSchemas', () => ({
   readSchemas: (source: unknown, target: unknown, params: unknown, options: unknown) => {
      compare.clients = [source, target];
      return compare.run(params, options);
   }
}));

const migration = vi.hoisted(() => ({ run: null as null | ((client: unknown, params: unknown, options: { tabUid: string; signal: AbortSignal }) => Promise<unknown>) }));
vi.mock('../../../src/main/libs/schemaDiff/writeMigration', () => ({
   writeMigration: (client: unknown, params: unknown, options: never) => migration.run(client, params, options)
}));

const rowCheck = vi.hoisted(() => ({ run: null as null | ((client: unknown, params: unknown, options: { tabUid: string; signal: AbortSignal; onProgress: (done: number, total: number) => void }) => Promise<unknown>) }));
vi.mock('../../../src/main/libs/schemaDiff/checkRows', () => ({
   checkRows: (client: unknown, params: unknown, options: never) => rowCheck.run(client, params, options)
}));

const params: CompareSchemasParams = { taskId: 'x', uid: 'a', schema: 's', targetUid: 'b', targetSchema: 't' };
const pair = { source: { name: 's' }, target: { name: 't' } } as SnapshotPair;

describe('compare-schemas', () => {
   const connections: Record<string, DatabaseClient> = {};
   let ipc: ReturnType<typeof fakeIpc>;

   beforeEach(() => {
      connections.a = offlineClient('pg');
      connections.b = offlineClient('pg');
      ipc = fakeIpc();
      schema(connections, ipc.ipc);
   });

   it('reads the schemas of two connections', async () => {
      compare.run = async () => pair;
      await expect(ipc.invoke('compare-schemas', params)).resolves.toEqual({ status: 'success', response: pair });
      expect(compare.clients).toEqual([connections.a, connections.b]);
   });

   it('tells the window how far it is', async () => {
      const send = vi.fn();
      compare.run = async (_params, { onProgress }: ReadOptions) => {
         onProgress({ side: 'target', done: 1, total: 4 });
         return pair;
      };
      await ipc.invokeFrom({ ...appEvent, sender: { send } }, 'compare-schemas', params);
      expect(send).toHaveBeenCalledWith('compare-schemas-progress', { taskId: 'x', side: 'target', done: 1, total: 4 });
   });

   // `validateSender` accepts every sender on Windows
   it.skipIf(process.platform === 'win32')('refuses any other page', async () => {
      await expect(ipc.invokeFrom(foreignEvent, 'compare-schemas', params)).resolves.toMatchObject({ status: 'error' });
   });

   it('stops when the window asks for it, and only that one', async () => {
      const stopped: string[] = [];
      compare.run = (_params, { signal }: ReadOptions) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
         stopped.push('x');
         reject(new Error('aborted'));
      }));
      const running = ipc.invoke('compare-schemas', params);
      await ipc.invoke('cancel-compare-schemas', 'another');
      expect(stopped).toEqual([]);
      await ipc.invoke('cancel-compare-schemas', 'x');
      await expect(running).resolves.toEqual({ status: 'success', response: { cancelled: true } });
      // Nothing left to stop
      await expect(ipc.invoke('cancel-compare-schemas', 'x')).resolves.toEqual({ status: 'success' });
   });

   it('answers with the error of a comparison that fails', async () => {
      compare.run = () => Promise.reject(new Error('no way'));
      await expect(ipc.invoke('compare-schemas', params)).resolves.toEqual({ status: 'error', response: 'Error: no way' });
   });
});

describe('write-migration', () => {
   const wanted = { taskId: 'x', targetUid: 'b' } as MigrationParams;
   const connections: Record<string, DatabaseClient> = {};
   let ipc: ReturnType<typeof fakeIpc>;

   beforeEach(() => {
      connections.b = offlineClient('pg');
      ipc = fakeIpc();
      schema(connections, ipc.ipc);
   });

   it('answers with the script for the connection of the destination', async () => {
      const clients: unknown[] = [];
      migration.run = async (client, received, { tabUid }) => {
         clients.push(client, received, tabUid);
         return { script: 'BEGIN;' };
      };
      await expect(ipc.invoke('write-migration', wanted)).resolves.toEqual({ status: 'success', response: { script: 'BEGIN;' } });
      expect(clients).toEqual([connections.b, wanted, 'migration-x']);
   });

   it('stops when the window asks for it', async () => {
      migration.run = (_client, _params, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
      const running = ipc.invoke('write-migration', wanted);
      await ipc.invoke('cancel-compare-schemas', 'x');
      await expect(running).resolves.toEqual({ status: 'success', response: { cancelled: true } });
   });

   // `validateSender` accepts every sender on Windows
   it.skipIf(process.platform === 'win32')('refuses any other page', async () => {
      await expect(ipc.invokeFrom(foreignEvent, 'write-migration', wanted)).resolves.toMatchObject({ status: 'error' });
   });
});

describe('check-rows', () => {
   const wanted = { taskId: 'x', targetUid: 'b' } as CheckRowsParams;
   const connections: Record<string, DatabaseClient> = {};
   let ipc: ReturnType<typeof fakeIpc>;

   beforeEach(() => {
      connections.b = offlineClient('pg');
      ipc = fakeIpc();
      schema(connections, ipc.ipc);
   });

   it('answers with the counts of the destination, and tells how far it is', async () => {
      const send = vi.fn();
      const received: unknown[] = [];
      rowCheck.run = async (client, params, { tabUid, onProgress }) => {
         received.push(client, params, tabUid);
         onProgress(1, 3);
         return { key: [{ reason: 'nulls', rows: 2 }] };
      };
      await expect(ipc.invokeFrom({ ...appEvent, sender: { send } }, 'check-rows', wanted)).resolves.toEqual({ status: 'success', response: { checks: { key: [{ reason: 'nulls', rows: 2 }] } } });
      expect(received).toEqual([connections.b, wanted, 'rows-x']);
      expect(send).toHaveBeenCalledWith('check-rows-progress', { taskId: 'x', done: 1, total: 3 });
   });

   it('stops when the window asks for it', async () => {
      rowCheck.run = (_client, _params, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
      const running = ipc.invoke('check-rows', wanted);
      await ipc.invoke('cancel-compare-schemas', 'x');
      await expect(running).resolves.toEqual({ status: 'success', response: { cancelled: true } });
   });

   // `validateSender` accepts every sender on Windows
   it.skipIf(process.platform === 'win32')('refuses any other page', async () => {
      await expect(ipc.invokeFrom(foreignEvent, 'check-rows', wanted)).resolves.toMatchObject({ status: 'error' });
   });
});
