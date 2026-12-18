/** New database files, databases in memory and data files */
import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { buildDataFileQuery, MEMORY_DATABASE } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import connection from '../../src/main/ipc-handlers/connection';
import { createClient } from '../../src/main/libs/db/EngineRegistry';
import { LocalTransfer } from '../../src/main/workers/LocalTransfer';
import { createExportTask, createImportTask } from '../../src/main/workers/transferTask';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const hasEngine = (name: string) => getTestEngines().some(engine => engine.name === name);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const connect = async (client: string, databasePath: string, uid?: string): Promise<any> => {
   const db = createClient({ client: client as ClientCode, uid, params: { databasePath, readonly: false } as never });
   await db.connect();
   return db;
};

let dir: string;
beforeAll(() => {
   dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-files-'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe.each(['sqlite', 'duckdb'].filter(hasEngine))('new %s file', client => {
   const create = (databasePath: string) => {
      const ipc = fakeIpc();
      connection({}, ipc.ipc);
      return ipc.invoke('create-database-file', { client, databasePath });
   };

   it('is an empty database that can be written', async () => {
      const file = path.join(dir, `nuovo l'anno ${client}.db`);
      await expect(create(file)).resolves.toEqual({ status: 'success', response: 'created' });

      const db = await connect(client, file);
      await db.raw('CREATE TABLE t (id INTEGER)');
      await db.raw('INSERT INTO t VALUES (7)');
      expect((await db.raw('SELECT id FROM t')).rows).toEqual([{ id: 7 }]);
      await db.destroy();
   });

   it('never replaces an existing file', async () => {
      const file = path.join(dir, `existing-${client}.db`);
      fs.writeFileSync(file, 'precious');
      await expect(create(file)).resolves.toEqual({ status: 'success', response: 'exists' });
      expect(fs.readFileSync(file, 'utf8')).toBe('precious');
   });

   it('reports a folder that is missing', async () => {
      await expect(create(path.join(dir, 'missing', 'a.db'))).resolves.toMatchObject({ status: 'error' });
   });
});

describe.runIf(hasEngine('duckdb'))('duckdb in memory', () => {
   it('each connection has its own database, kept while a client of the connection is open', async () => {
      const first = await connect('duckdb', MEMORY_DATABASE, 'C:1');
      const other = await connect('duckdb', MEMORY_DATABASE, 'C:2');
      await first.raw('CREATE TABLE t AS SELECT 1 AS id');
      await expect(other.raw('SELECT * FROM t')).rejects.toThrow(/does not exist/);

      // The window is reloaded: the new client connects before the old one is closed
      const reconnected = await connect('duckdb', MEMORY_DATABASE, 'C:1');
      await first.destroy();
      expect((await reconnected.raw('SELECT * FROM t')).rows).toEqual([{ id: 1 }]);

      await reconnected.destroy();
      const again = await connect('duckdb', MEMORY_DATABASE, 'C:1');
      await expect(again.raw('SELECT * FROM t')).rejects.toThrow(/does not exist/);
      await again.destroy();
      await other.destroy();
   });

   it('query tabs, export and import work on the same database', async () => {
      const db = await connect('duckdb', MEMORY_DATABASE, 'C:3');
      await db.raw('CREATE TABLE t AS SELECT 42 AS id', { tabUid: 'T:1', autocommit: true });

      const outputFile = path.join(dir, 'memory.sql');
      const run = (task: typeof createExportTask | typeof createImportTask, message: unknown) => new Promise<void>((resolve, reject) => {
         const transfer = new LocalTransfer(task as never);
         transfer.on('message', (event: string | { type: string; payload: unknown }) => {
            const { type, payload } = typeof event === 'string' ? JSON.parse(event) : event;
            if (type === 'end') resolve();
            else if (type === 'error' || type === 'query-error') reject(new Error(JSON.stringify(payload)));
         });
         transfer.postMessage(message as never);
      });

      const config = await db.getDbConfig();
      await run(createExportTask, {
         type: 'init',
         client: { name: 'duckdb', config },
         tables: [{ table: 't', includeStructure: true, includeContent: true, includeDropStatement: true }],
         options: { schema: 'main', outputFile, outputFormat: 'sql', includes: {}, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' }
      });
      expect(fs.readFileSync(outputFile, 'utf8')).toContain('42');

      await db.raw('DROP TABLE t');
      await run(createImportTask, { type: 'init', dbConfig: config, options: { uid: 'C:3', type: 'duckdb', schema: 'main', file: outputFile } });
      expect((await db.raw('SELECT * FROM t')).rows).toEqual([{ id: 42 }]);
      await db.destroy();
   });

   it('reads data files in place, with any name', async () => {
      const db = await connect('duckdb', MEMORY_DATABASE);
      for (const name of ['vendite l\'anno [2024] {a} (1).csv', 'PIÙ*.JSON'.replace('*', ''), 'a.parquet']) {
         const file = path.join(dir, name);
         if (/csv$/.test(name)) fs.writeFileSync(file, 'id;nome\n1;Anna\n');
         else if (/json$/i.test(name)) fs.writeFileSync(file, '[{"id":1,"nome":"Anna"}]');
         else await db.raw(`COPY (SELECT 1::BIGINT AS id, 'Anna' AS nome) TO '${file.replace(/'/g, '\'\'')}'`);

         const { rows } = await db.raw(buildDataFileQuery(customizations.duckdb, file), { tabUid: 'T:1', autocommit: true });
         expect(rows.map((row: { id: unknown; nome: string }) => [Number(row.id), row.nome]), name).toEqual([[1, 'Anna']]);
      }
      await db.destroy();
   });
});
