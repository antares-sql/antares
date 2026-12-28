/** `compare-schemas`: progress to the window, and a cancellation is an answer, not an error */
import { CompareSchemasParams, SchemaDiff } from 'common/interfaces/schemaDiff';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import schema from '../../../src/main/ipc-handlers/schema';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { CompareOptions } from '../../../src/main/libs/schemaDiff/compareConnections';
import { appEvent, fakeIpc, foreignEvent } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));

const compare = vi.hoisted(() => ({ run: null as null | ((params: unknown, options: unknown) => Promise<unknown>), clients: [] as unknown[] }));
vi.mock('../../../src/main/libs/schemaDiff/compareConnections', () => ({
   compareConnections: (source: unknown, target: unknown, params: unknown, options: unknown) => {
      compare.clients = [source, target];
      return compare.run(params, options);
   }
}));

const params: CompareSchemasParams = { taskId: 'x', uid: 'a', schema: 's', targetUid: 'b', targetSchema: 't' };
const diff = { objects: [] } as unknown as SchemaDiff;

describe('compare-schemas', () => {
   const connections: Record<string, DatabaseClient> = {};
   let ipc: ReturnType<typeof fakeIpc>;

   beforeEach(() => {
      connections.a = offlineClient('pg');
      connections.b = offlineClient('pg');
      ipc = fakeIpc();
      schema(connections, ipc.ipc);
   });

   it('compares the schemas of two connections', async () => {
      compare.run = async () => diff;
      await expect(ipc.invoke('compare-schemas', params)).resolves.toEqual({ status: 'success', response: diff });
      expect(compare.clients).toEqual([connections.a, connections.b]);
   });

   it('tells the window how far it is', async () => {
      const send = vi.fn();
      compare.run = async (_params, { onProgress }: CompareOptions) => {
         onProgress({ side: 'target', done: 1, total: 4 });
         return diff;
      };
      await ipc.invokeFrom({ ...appEvent, sender: { send } }, 'compare-schemas', params);
      expect(send).toHaveBeenCalledWith('compare-schemas-progress', { taskId: 'x', side: 'target', done: 1, total: 4 });
   });

   it('refuses any other page', async () => {
      await expect(ipc.invokeFrom(foreignEvent, 'compare-schemas', params)).resolves.toMatchObject({ status: 'error' });
   });

   it('stops when the window asks for it, and only that one', async () => {
      const stopped: string[] = [];
      compare.run = (_params, { signal }: CompareOptions) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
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
