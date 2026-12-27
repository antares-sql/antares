/** `copy-schema`: what is checked before anything is written, and the task it starts */
import { existsSync } from 'fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import schema from '../../../src/main/ipc-handlers/schema';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { TaskRegistry } from '../../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';

const threads = vi.hoisted(() => ({ list: [] as { emit: (event: string, payload: unknown) => void; messages: Record<string, unknown>[] }[] }));

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));
vi.mock('worker_threads', async () => {
   const { EventEmitter: Emitter } = await import('events');
   class Worker extends Emitter {
      messages: Record<string, unknown>[] = [];
      constructor () {
         super();
         threads.list.push(this);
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

const table = (name: string) => ({ name, type: 'table' });
const empty = { functions: [], procedures: [], triggers: [], schedulers: [] } as Record<string, unknown>;

function setup (targetTables: string[] = [], { readonly = false, targetClient = 'mysql', newSchema = false } = {}) {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const source: any = offlineClient('mysql');
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const target: any = offlineClient(targetClient as never);
   const created: string[] = [];
   Object.assign(source, {
      getDbConfig: async () => ({ host: 'one' }),
      getSchemaIdentity: async () => 'one',
      getDatabaseCollation: async () => 'utf8mb4_bin',
      getStructure: async () => [{ name: 'shop', ...empty, tables: [table('users'), table('orders')] }]
   });
   Object.assign(target, {
      getDbConfig: async () => ({ host: 'two' }),
      getSchemaIdentity: async () => 'two',
      getCollations: async () => [{ collation: 'utf8mb4_bin' }],
      createSchema: async ({ name }: { name: string }) => created.push(name),
      dropSchema: async ({ database }: { database: string }) => created.splice(created.indexOf(database), 1),
      getStructure: async () => newSchema && !created.length ? [] : [{ name: 'dest', ...empty, tables: targetTables.map(table) }]
   });
   Object.defineProperty(target, 'isReadOnly', { value: readonly });
   const registry = new TaskRegistry();
   const ipc = fakeIpc();
   schema({ a: source, b: target } as Record<string, DatabaseClient>, ipc.ipc, registry);
   const copy = (params: Record<string, unknown> = {}) => ipc.invoke('copy-schema', {
      taskId: 'c1',
      uid: 'a',
      schema: 'shop',
      targetUid: 'b',
      targetSchema: 'dest',
      tables: ['users', 'orders'].map(name => ({ table: name, includeStructure: true, includeContent: true })),
      includes: {},
      ...params
   });
   return { source, target, copy, registry, created };
}

const nextThread = async () => {
   await vi.waitFor(() => expect(threads.list).toHaveLength(1));
   return threads.list[0];
};

afterEach(() => {
   threads.list = [];
});

describe('copy-schema', () => {
   it('starts a task on both connections, with its warnings', async () => {
      const { copy, registry } = setup();
      const answer = copy();
      const thread = await nextThread();
      expect(registry.get('c1')).toMatchObject({
         kind: 'copy',
         uid: 'a',
         schema: 'shop',
         targetUid: 'b',
         targetSchema: 'dest',
         busy: [
            { uid: 'a', schema: 'shop', table: 'users', use: 'export' },
            { uid: 'a', schema: 'shop', table: 'orders', use: 'export' },
            { uid: 'b', schema: 'dest', use: 'import-schema' }
         ]
      });
      expect(thread.messages[0]).toMatchObject({ type: 'init', source: { config: { host: 'one' } }, target: { config: { host: 'two', schema: 'dest' } } });
      expect(registry.runningImport('b')?.id).toBe('c1');
      expect(registry.runningImport('a')).toBeUndefined();

      const warning = { code: 'foreignKeySkipped', table: 'orders', refTable: 'users' };
      thread.emit('message', { type: 'warning', payload: warning });
      thread.emit('message', { type: 'end', payload: { cancelled: false } });
      await expect(answer).resolves.toEqual({ status: 'success', response: { cancelled: false } });
      expect(registry.get('c1')).toMatchObject({ status: 'completed', warnings: [warning] });
   });

   it('answers with what the destination already has, until it is all accepted', async () => {
      const { copy, registry } = setup(['users', 'orders']);
      const conflicts = [{ type: 'table', name: 'users' }, { type: 'table', name: 'orders' }];
      await expect(copy()).resolves.toEqual({ status: 'success', response: { conflicts } });
      await expect(copy({ replace: ['table users'] })).resolves.toEqual({ status: 'success', response: { conflicts } });
      expect(threads.list).toHaveLength(0);
      expect(registry.list()).toEqual([]);

      copy({ replace: ['table users', 'table orders'] });
      const thread = await nextThread();
      expect(thread.messages[0].tables).toMatchObject([{ table: 'users', includeDropStatement: true }, { table: 'orders', includeDropStatement: true }]);
   });

   it.each([
      ['a read-only destination', { readonly: true }, {}, 'read-only'],
      ['a read-only destination of another engine', { targetClient: 'pg', readonly: true }, {}, 'read-only'],
      ['only views to another engine', { targetClient: 'pg' }, { tables: [], includes: { views: true } }, 'Nothing to copy'],
      ['rows without their table', {}, { tables: [{ table: 'users', includeStructure: false, includeContent: true }] }, 'only with its structure'],
      ['nothing', {}, { tables: [] }, 'Nothing to copy'],
      ['a closed connection', {}, { targetUid: 'closed' }, 'must be open'],
      ['a new schema that exists', {}, { isNewSchema: true }, 'already exists']
   ])('refuses %s', async (_, options, params, reason) => {
      const { copy, registry } = setup([], options);
      await expect(copy(params)).resolves.toEqual({ status: 'error', response: expect.stringContaining(reason) });
      expect(threads.list).toHaveLength(0);
      expect(registry.list()).toEqual([]);
   });

   it('refuses the same schema through another connection', async () => {
      const { copy, target } = setup();
      target.getSchemaIdentity = async () => 'one';
      await expect(copy()).resolves.toEqual({ status: 'error', response: expect.stringContaining('are the same') });
   });

   it('one import or copy at a time into a connection, and no table read by an export is dropped', async () => {
      const { copy, registry } = setup(['users']);
      registry.start({ id: 'i', kind: 'import-sql', uid: 'b', busy: [] }, { cancel: () => null });
      await expect(copy()).resolves.toMatchObject({ status: 'error' });
      registry.finish('i', 'completed');

      registry.start({ id: 'e', kind: 'export', uid: 'b', busy: [{ uid: 'b', schema: 'dest', table: 'users', use: 'export' }] }, { cancel: () => null });
      await expect(copy({ replace: ['table users'] })).resolves.toEqual({ status: 'error', response: expect.stringContaining('in use') });
   });

   it('stopped before it starts, it copies nothing and leaves no new schema', async () => {
      threads.list = [];
      const { copy, target, registry, created } = setup([], { newSchema: true });
      const createSchema = target.createSchema;
      target.createSchema = async (params: { name: string }) => {
         await createSchema(params);
         expect(registry.cancel('c1')).toBe(true);
      };
      await expect(copy({ isNewSchema: true })).resolves.toEqual({ status: 'success', response: { cancelled: true } });
      expect(threads.list).toHaveLength(0);
      expect(created).toEqual([]);
   });

   it('a new file only for the engines that have one, and never without a source', async () => {
      const { copy } = setup();
      const newFile = { client: 'pg', databasePath: 'x' };
      await expect(copy({ newFile })).resolves.toEqual({ status: 'error', response: expect.stringContaining('can\'t create a database') });
      await expect(copy({ uid: 'closed', newFile: { client: 'sqlite', databasePath: 'x' } })).resolves.toEqual({ status: 'error', response: expect.stringContaining('must be open') });
      expect(existsSync('x')).toBe(false);
   });

   it('the schema created for a copy that failed is removed only if empty', async () => {
      for (const [tables, left] of [[[], []], [['partial'], ['dest']]]) {
         threads.list = [];
         const { copy, created } = setup(tables, { newSchema: true });
         const answer = copy({ isNewSchema: true });
         const thread = await nextThread();
         expect(created).toEqual(['dest']);
         thread.emit('message', { type: 'error', payload: 'Error: no' });
         await expect(answer).resolves.toEqual({ status: 'error', response: 'Error: no' });
         expect(created).toEqual(left);
      }
   });
});
