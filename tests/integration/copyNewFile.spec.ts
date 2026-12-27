/** Copy to a database file that doesn't exist yet, with the handler of the app: from every engine to the ones made of a file */
import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { CopySchemaParams, PreviewCopyParams } from 'common/interfaces/copy';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import schemaHandlers from '../../src/main/ipc-handlers/schema';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { appEvent, fakeIpc } from '../helpers/fakeIpc';
import { createClient } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));
// The thread is the same task in this process
vi.mock('worker_threads', async original => {
   const { LocalTransfer } = await import('../../src/main/workers/LocalTransfer');
   const { createCopyTask } = await import('../../src/main/workers/transferTask');
   return {
      ...await original<object>(),
      Worker: class extends LocalTransfer {
         constructor () {
            super(createCopyTask);
         }
      }
   };
});

const folder = path.join(os.tmpdir(), `antares-new-file-${process.pid}`);
const FILES: [ClientCode, string][] = [['sqlite', 'db'], ['duckdb', 'duckdb']];

beforeAll(() => fs.mkdirSync(folder, { recursive: true }));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

describe.each(getTestEngines())('from $name', engine => {
   let source: Place;
   const id = (name: string) => source.client.dialect.quoteIdentifier(name);
   const ref = (name: string) => ['sqlite', 'firebird'].includes(engine.name) ? id(name) : `${id(source.schema)}.${id(name)}`;

   beforeAll(async () => {
      source = await openPlace(engine, 'it_new_file');
      await source.reset();
      for (const sql of [
         `CREATE TABLE ${ref('parent')} (${id('id')} INTEGER NOT NULL PRIMARY KEY, ${id('name')} VARCHAR(50))`,
         `CREATE TABLE ${ref('child')} (${id('id')} INTEGER NOT NULL PRIMARY KEY, ${id('parent_id')} INTEGER, FOREIGN KEY (${id('parent_id')}) REFERENCES ${ref('parent')} (${id('id')}))`,
         `INSERT INTO ${ref('parent')} VALUES (1, 'it''s')`,
         `INSERT INTO ${ref('child')} VALUES (1, 1)`,
         `CREATE VIEW ${ref('v')} AS SELECT ${id('name')} FROM ${ref('parent')}`
      ]) await source.client.raw(sql, { split: false });
   });
   afterAll(() => source?.close());

   describe.each(FILES)('to a new file of %s', (client, extension) => {
      const databasePath = path.join(folder, `${engine.name}.${extension}`);
      let registry: TaskRegistry;
      let ipc: ReturnType<typeof fakeIpc>;

      beforeEach(() => {
         for (const file of fs.readdirSync(folder)) fs.rmSync(path.join(folder, file));
         registry = new TaskRegistry();
         ipc = fakeIpc();
         schemaHandlers({ src: source.client }, ipc.ipc, registry);
      });

      const tables = ['parent', 'child'].map(table => ({ table, includeStructure: true, includeContent: true }));
      const copy = async (params: Partial<CopySchemaParams> = {}) => {
         const preview: PreviewCopyParams = { taskId: 'p', uid: 'src', schema: source.schema, targetClient: client, tables };
         const isConverted = !customizations[engine.name].copyTo.includes(client);
         const { response } = isConverted ? await ipc.invokeFrom({ ...appEvent, sender: { send: (): null => null } }, 'preview-copy', preview) as { response: { facts: CopySchemaParams['facts'] } } : { response: { facts: undefined } };
         if (typeof response === 'string') throw new Error(response);
         expect(fs.readdirSync(folder)).toEqual([]); // The preview creates nothing
         return await ipc.invoke('copy-schema', {
            taskId: 'c',
            uid: 'src',
            schema: source.schema,
            targetUid: 'new',
            targetSchema: '',
            newFile: { client, databasePath },
            tables,
            includes: isConverted ? {} : { views: true },
            facts: response.facts,
            ...params
         });
      };
      /** The file opened as the connection it can be saved with */
      const read = async () => {
         const saved = createClient({ client, uid: 'new', params: { databasePath, readonly: false } as never });
         await saved.connect();
         try {
            const structure = await saved.getStructure(new Set(['main', source.schema])) as { name: string; tables: { name: string }[] }[];
            const schema = structure.find(({ tables }) => tables.length);
            const { rows } = await saved.raw(`SELECT p."name" FROM "${schema.name}"."child" c JOIN "${schema.name}"."parent" p ON p."id" = c."parent_id"`);
            return { schema: schema.name, names: schema.tables.map(({ name }) => name).sort(), rows };
         }
         finally {
            await saved.destroy();
         }
      };

      it('creates it with the tables and their rows', async () => {
         await expect(copy()).resolves.toEqual({ status: 'success', response: { cancelled: false } });
         expect(registry.get('c')).toMatchObject({ kind: 'copy', status: 'completed', targetUid: 'new', targetFile: databasePath });
         expect(fs.readdirSync(folder)).toEqual([path.basename(databasePath)]);
         const isSame = engine.name === client;
         expect(await read()).toEqual({
            schema: isSame ? source.schema : 'main',
            names: isSame ? ['child', 'parent', 'v'] : ['child', 'parent'],
            rows: [{ name: 'it\'s' }]
         });
      });

      it('leaves nothing after an error or a stop', async () => {
         await expect(copy({ tables: [{ table: 'missing', includeStructure: true, includeContent: true }] }))
            .resolves.toEqual({ status: 'error', response: expect.stringContaining('missing') });
         expect(fs.readdirSync(folder)).toEqual([]);

         registry.onChange(({ status }) => {
            if (status === 'running') registry.cancel('c');
         });
         await expect(copy()).resolves.toEqual({ status: 'success', response: { cancelled: true } });
         expect(fs.readdirSync(folder)).toEqual([]);
      });

      it('never touches a file that is there', async () => {
         await expect(copy()).resolves.toMatchObject({ status: 'success' });
         const before = fs.readFileSync(databasePath);
         const answer = await ipc.invoke('copy-schema', {
            taskId: 'again', uid: 'src', schema: source.schema, targetUid: 'new', targetSchema: '', newFile: { client, databasePath }, tables, includes: {}
         });
         expect(answer).toEqual({ status: 'error', response: expect.stringContaining('already exists') });
         expect(fs.readFileSync(databasePath).equals(before)).toBe(true);
      });
   });
});

describe.runIf(getTestEngines().some(({ name }) => name === 'duckdb'))('names of DuckDB', () => {
   it('a schema keeps its name, and the file can\'t have the same', async () => {
      const [engine] = getTestEngines().filter(({ name }) => name === 'duckdb');
      const place = await openPlace(engine, 'sales');
      try {
         await place.reset();
         await place.client.raw('CREATE TABLE sales.items (id INTEGER PRIMARY KEY)');
         await place.client.raw('CREATE MACRO sales.twice(a) AS a * 2');
         await place.client.raw('CREATE VIEW sales.v AS SELECT sales.twice(id) AS id FROM sales.items');
         const ipc = fakeIpc();
         schemaHandlers({ src: place.client }, ipc.ipc, new TaskRegistry());
         const copy = (file: string) => ipc.invoke('copy-schema', {
            taskId: file,
            uid: 'src',
            schema: 'sales',
            targetUid: 'new',
            targetSchema: '',
            newFile: { client: 'duckdb', databasePath: path.join(folder, file) },
            tables: [{ table: 'items', includeStructure: true, includeContent: true }],
            includes: { views: true, functions: true }
         });
         for (const file of fs.readdirSync(folder)) fs.rmSync(path.join(folder, file));
         await expect(copy('Sales.duckdb')).resolves.toEqual({ status: 'error', response: expect.stringContaining('name of its schema') });
         expect(fs.readdirSync(folder)).toEqual([]);
         await expect(copy('copied.duckdb')).resolves.toEqual({ status: 'success', response: { cancelled: false } });
         const saved = createClient({ client: 'duckdb', uid: 'new', params: { databasePath: path.join(folder, 'copied.duckdb'), readonly: false } as never });
         await saved.connect();
         await expect(saved.raw('SELECT id FROM sales.v')).resolves.toMatchObject({ rows: [] });
         await saved.destroy();
      }
      finally {
         await place.close();
      }
   });
});
