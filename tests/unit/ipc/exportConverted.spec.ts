/** `export` and `preview-copy` of a file for another engine: converted before the task, that only writes */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import schema from '../../../src/main/ipc-handlers/schema';
import taskHandlers from '../../../src/main/ipc-handlers/tasks';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { TaskRegistry } from '../../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';

const mocks = vi.hoisted(() => ({
   threads: [] as { emit: (event: string, payload: unknown) => void; messages: Record<string, unknown>[] }[],
   prepareFile: vi.fn(),
   previewFile: vi.fn(),
   previewCopy: vi.fn()
}));

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));
vi.mock('../../../src/main/libs/dataCopy/prepareDataCopy', () => ({ ...mocks, prepareDataCopy: vi.fn() }));
vi.mock('worker_threads', async () => {
   const { EventEmitter: Emitter } = await import('events');
   class Worker extends Emitter {
      messages: Record<string, unknown>[] = [];
      constructor () {
         super();
         mocks.threads.push(this);
      }

      postMessage (message: Record<string, unknown>) {
         this.messages.push(message);
      }

      terminate () {
         return Promise.resolve(0);
      }
   }
   return { Worker };
});

const tables = [{ table: 'users', includeStructure: true, includeContent: true, includeDropStatement: false }];
const convertTo = { client: 'pg', facts: {}, choices: {} };

function setup () {
   const source = offlineClient('mysql');
   Object.assign(source, { getDbConfig: async () => ({ host: 'one' }) });
   const registry = new TaskRegistry();
   const ipc = fakeIpc();
   schema({ a: source } as unknown as Record<string, DatabaseClient>, ipc.ipc, registry);
   taskHandlers(ipc.ipc, registry);
   const run = (params: Record<string, unknown> = {}) => ipc.invoke('export', {
      uid: 'a', type: 'mysql', taskId: 'e1', schema: 'shop', tables, outputFile: 'no-such-file.sql', ...params
   });
   return { source, ipc, registry, run };
}

beforeEach(() => {
   mocks.threads.length = 0;
   vi.clearAllMocks();
});

describe('SQL file for another engine', () => {
   it('gives the converted tables to the task', async () => {
      const conversion = { client: 'pg', tables: [{ name: 'users' }] };
      mocks.prepareFile.mockResolvedValue(conversion);
      const { source, run } = setup();
      const answer = run({ convertTo });
      await vi.waitFor(() => expect(mocks.threads[0]?.messages).toHaveLength(1));
      expect(mocks.prepareFile).toHaveBeenCalledWith(source, { schema: 'shop', tables }, convertTo);
      expect(mocks.threads[0].messages[0]).toMatchObject({ type: 'init', client: { name: 'mysql' }, options: { conversion, tables } });
      mocks.threads[0].emit('message', { type: 'error', payload: 'Error: no' });
      await expect(answer).resolves.toMatchObject({ status: 'error' });
   });

   it('starts nothing when the tables can\'t be converted', async () => {
      mocks.prepareFile.mockRejectedValue(new Error('Table not found'));
      const { registry, run } = setup();
      await expect(run({ convertTo })).resolves.toEqual({ status: 'error', response: expect.stringContaining('Table not found') });
      expect(mocks.threads).toHaveLength(0);
      expect(registry.list().filter(({ status }) => status === 'running')).toEqual([]);
   });

   it('stopped while the tables are converted, it writes nothing', async () => {
      let converted: (conversion: unknown) => void;
      mocks.prepareFile.mockReturnValue(new Promise(resolve => {
         converted = resolve;
      }));
      const { ipc, registry, run } = setup();
      const answer = run({ convertTo });
      await vi.waitFor(() => expect(mocks.prepareFile).toHaveBeenCalled());
      await expect(ipc.invoke('cancel-task', { id: 'e1' })).resolves.toEqual({ status: 'success', response: { willAbort: true } });
      converted({ client: 'pg' });
      await expect(answer).resolves.toEqual({ status: 'success', response: { cancelled: true } });
      expect(mocks.threads).toHaveLength(0);
      expect(registry.cancel('e1')).toBe(false);
   });

   it('a file for the same engine is not converted', async () => {
      const { run } = setup();
      const answer = run();
      await vi.waitFor(() => expect(mocks.threads[0]?.messages).toHaveLength(1));
      expect(mocks.prepareFile).not.toHaveBeenCalled();
      expect(mocks.threads[0].messages[0].options).not.toHaveProperty('conversion');
      mocks.threads[0].emit('message', { type: 'error', payload: 'Error: no' });
      await answer;
   });

   it('the preview needs no connection to the destination', async () => {
      mocks.previewFile.mockResolvedValue({ differences: [] });
      const { source, ipc } = setup();
      const params = { taskId: 'p', uid: 'a', schema: 'shop', targetClient: 'pg', tables };
      await expect(ipc.invoke('preview-copy', params)).resolves.toEqual({ status: 'success', response: { differences: [] } });
      expect(mocks.previewFile).toHaveBeenCalledWith(source, 'pg', params, expect.anything());
      expect(mocks.previewCopy).not.toHaveBeenCalled();
   });
});
