/**
 * Exports and imports as background tasks: each with its own id in the registry, several at a time,
 * one import at a time per connection, cancelled one by one.
 */
import { TaskInfo } from 'common/interfaces/tasks';
import { describe, expect, it, vi } from 'vitest';

import schema from '../../../src/main/ipc-handlers/schema';
import tasksHandlers from '../../../src/main/ipc-handlers/tasks';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { TaskRegistry } from '../../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';

const threads = vi.hoisted(() => ({ list: [] as { emit: (event: string, payload: unknown) => void; messages: { type: string }[] }[] }));

vi.mock('electron', () => ({
   app: { getPath: () => '' },
   dialog: { showMessageBox: async () => ({ response: 1 }) },
   ipcMain: {}
}));

/** Worker threads driven by the test */
vi.mock('worker_threads', async () => {
   const { EventEmitter: Emitter } = await import('events');
   class Worker extends Emitter {
      messages: { type: string }[] = [];
      constructor () {
         super();
         threads.list.push(this);
      }

      postMessage (message: { type: string }) {
         this.messages.push(message);
         if (message.type === 'cancel') setTimeout(() => this.emit('message', { type: 'cancel' }), 0);
      }

      terminate () {
         return Promise.resolve(0);
      }
   }
   return { Worker };
});

function setup () {
   const connections: Record<string, DatabaseClient> = {};
   for (const uid of ['a', 'b']) {
      const client = offlineClient('mysql');
      vi.spyOn(client as never as { getDbConfig: () => Promise<unknown> }, 'getDbConfig').mockResolvedValue({});
      connections[uid] = client;
   }
   const registry = new TaskRegistry();
   const ipc = fakeIpc();
   schema(connections, ipc.ipc, registry);
   tasksHandlers(ipc.ipc, registry);
   return { ipc, registry };
}

const nextThread = async (count: number) => {
   await vi.waitFor(() => expect(threads.list.length).toBeGreaterThanOrEqual(count));
   return threads.list[count - 1];
};

const exportParams = (uid: string, taskId: string) => ({
   uid,
   taskId,
   type: 'mysql',
   schema: 's',
   tables: [{ table: 't', includeStructure: true, includeContent: true, includeDropStatement: false }],
   outputFile: `${__filename}.${taskId}.does-not-exist.sql`
});

describe('export and import tasks', () => {
   it('two exports of different connections run together and one is cancelled alone', async () => {
      const { ipc, registry } = setup();
      const before = threads.list.length;
      const first = ipc.invoke('export', exportParams('a', 'e1'));
      const firstThread = await nextThread(before + 1);
      const second = ipc.invoke('export', exportParams('b', 'e2'));
      const secondThread = await nextThread(before + 2);

      firstThread.emit('message', { type: 'export-progress', payload: { totalItems: 4, currentItemIndex: 1, currentItem: 't', op: 'FETCH' } });
      secondThread.emit('message', { type: 'export-progress', payload: { totalItems: 2, currentItemIndex: 1, currentItem: 't', op: 'WRITE' } });
      expect(registry.get('e1').progress).toEqual({ percentage: 25, op: 'FETCH', item: 't' });
      expect(registry.get('e2').progress).toEqual({ percentage: 50, op: 'WRITE', item: 't' });

      await expect(ipc.invoke('cancel-task', { id: 'e1' })).resolves.toEqual({ status: 'success', response: { willAbort: true } });
      await expect(first).resolves.toEqual({ status: 'success', response: { cancelled: true } });
      expect(secondThread.messages.map(m => m.type)).toEqual(['init']);
      expect(registry.get('e1').status).toBe('cancelled');
      expect(registry.get('e2').status).toBe('running');

      secondThread.emit('message', { type: 'end', payload: { cancelled: false } });
      await expect(second).resolves.toEqual({ status: 'success', response: { cancelled: false } });
      expect(registry.get('e2').status).toBe('completed');
   });

   it('the worker never gets the task id among its options', async () => {
      const { ipc } = setup();
      const before = threads.list.length;
      ipc.invoke('export', exportParams('a', 'e3'));
      const thread = await nextThread(before + 1);
      expect(JSON.stringify(thread.messages[0])).not.toContain('taskId');
   });

   it('declares the exported tables as in use', async () => {
      const { ipc, registry } = setup();
      const before = threads.list.length;
      ipc.invoke('export', exportParams('a', 'e4'));
      await nextThread(before + 1);
      expect(registry.get('e4').busy).toEqual([{ uid: 'a', schema: 's', table: 't', use: 'export' }]);
   });

   it('one import at a time per connection', async () => {
      const { ipc, registry } = setup();
      const before = threads.list.length;
      ipc.invoke('import-sql', { uid: 'a', taskId: 'i1', type: 'mysql', schema: 's', file: 'dump.sql' });
      const thread = await nextThread(before + 1);
      expect(registry.get('i1')).toMatchObject({ kind: 'import-sql', file: 'dump.sql', busy: [{ uid: 'a', schema: 's', use: 'import-schema' }] });

      await expect(ipc.invoke('import-sql', { uid: 'a', taskId: 'i2', type: 'mysql', schema: 's', file: 'other.sql' }))
         .resolves.toEqual({ status: 'error', response: 'An import is already running on this connection' });
      ipc.invoke('import-sql', { uid: 'b', taskId: 'i3', type: 'mysql', schema: 's', file: 'other.sql' });
      await nextThread(before + 2);

      thread.emit('message', { type: 'import-progress', payload: { percentage: 12.345, queryCount: 7 } });
      thread.emit('message', { type: 'query-error', payload: { time: 't', message: 'boom' } });
      expect(registry.get('i1')).toMatchObject({ progress: { percentage: 12.3, queryCount: 7 }, errors: [{ time: 't', message: 'boom' }] });
   });

   it('an import whose file decides uses the schemas of the file', async () => {
      const { ipc, registry } = setup();
      const before = threads.list.length;
      ipc.invoke('import-sql', { uid: 'a', taskId: 'i4', type: 'mysql', schema: '', destination: 'file', writtenSchemas: ['x', 'y'], file: 'dump.sql' });
      await nextThread(before + 1);
      expect(registry.get('i4')).toMatchObject({ schema: 'x', busy: [{ uid: 'a', schema: 'x', use: 'import-schema' }, { uid: 'a', schema: 'y', use: 'import-schema' }] });
   });

   it('a failed task keeps its error', async () => {
      const { ipc, registry } = setup();
      const before = threads.list.length;
      const result = ipc.invoke('export', exportParams('a', 'e5'));
      const thread = await nextThread(before + 1);
      thread.emit('message', { type: 'error', payload: 'disk full' });
      await expect(result).resolves.toEqual({ status: 'error', response: 'disk full' });
      expect(registry.get('e5')).toMatchObject({ status: 'error', error: 'disk full' });
   });

   it('lists and clears the tasks', async () => {
      const { ipc, registry } = setup();
      const before = threads.list.length;
      const result = ipc.invoke('export', exportParams('a', 'e6'));
      const thread = await nextThread(before + 1);
      const listed = await ipc.invoke('get-tasks') as { response: TaskInfo[] };
      expect(listed.response.map(t => t.id)).toEqual(['e6']);
      thread.emit('message', { type: 'end', payload: { cancelled: false } });
      await result;
      await ipc.invoke('clear-tasks');
      expect(registry.list()).toEqual([]);
   });

   it('cancelling a task that already ended changes nothing', async () => {
      const { ipc } = setup();
      await expect(ipc.invoke('cancel-task', { id: 'missing' })).resolves.toEqual({ status: 'success', response: { willAbort: false } });
   });
});
