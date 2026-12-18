/** Behaviors of DuckDB that differ from the other engines */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { createClient } from '../../src/main/libs/db/EngineRegistry';
import { LocalTransfer } from '../../src/main/workers/LocalTransfer';
import { createExportTask, createImportTask } from '../../src/main/workers/transferTask';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

describe.runIf(getTestEngines().some(engine => engine.name === 'duckdb'))('duckdb', () => {
   const databasePath = path.join(os.tmpdir(), `antares-it-duck-${process.pid}.duckdb`);
   const dump = path.join(os.tmpdir(), `antares-it-duck-${process.pid}.sql`);
   const connect = async (readonly = false, uid = 'it') => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const connection: any = createClient({ client: 'duckdb', uid, params: { databasePath, readonly } as never });
      await connection.connect();
      return connection;
   };
   const none = () => ({ additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] });
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   let client: any;

   beforeAll(async () => {
      const { DuckDBInstance } = await import('@duckdb/node-api');
      (await DuckDBInstance.create(databasePath)).closeSync();
      client = await connect();
   });

   afterAll(async () => {
      await client?.destroy();
      for (const file of [databasePath, `${databasePath}.wal`, dump]) fs.rmSync(file, { force: true });
   });

   /** The table as the designer sends it, with some changes */
   const alter = async (table: string, changes: Record<string, unknown>) => {
      const ref = { schema: 'main', table };
      const definition = await client.getTableDefinition(ref);
      await client.alterTable({
         ...ref,
         additions: [],
         changes: [],
         deletions: [],
         indexChanges: none(),
         foreignChanges: none(),
         checkChanges: none(),
         options: {},
         ...changes,
         tableStructure: { name: table, fields: definition.fields, indexes: definition.indexes, foreigns: definition.foreigns, checks: definition.checks, ...changes.tableStructure as object }
      });
   };

   describe.sequential('table designer', () => {
      const ref = { schema: 'main', table: 'orders' };

      beforeAll(async () => {
         await client.raw(`CREATE SEQUENCE orders_seq; CREATE TABLE customers (id INTEGER PRIMARY KEY);
            CREATE TABLE orders (id INTEGER DEFAULT nextval('orders_seq') PRIMARY KEY, customer INTEGER, total DECIMAL(10,2), CHECK (total >= 0));
            CREATE INDEX orders_total ON orders (total);
            COMMENT ON TABLE orders IS 'Orders';
            CREATE VIEW totals AS SELECT total FROM orders;
            INSERT INTO customers VALUES (1); INSERT INTO orders (customer, total) VALUES (1, 10.5), (NULL, 3)`);
      });

      it('changes the type of an indexed column, keeping data, indexes, checks and comments', async () => {
         const { fields } = await client.getTableDefinition(ref);
         const total = { ...fields[2], orgName: 'total', numPrecision: 12, numLength: 12, numScale: 3 };
         await alter('orders', { changes: [total], tableStructure: { fields: [fields[0], fields[1], total] } });

         const after = await client.getTableDefinition(ref);
         expect(after.fields[2]).toMatchObject({ name: 'total', type: 'DECIMAL', numPrecision: 12, numScale: 3 });
         expect(after.indexes.map((index: { name: string }) => index.name)).toContain('orders_total');
         expect(after.checks).toHaveLength(1);
         expect(after.comment).toBe('Orders');
         expect((await client.raw('SELECT total FROM totals ORDER BY total')).rows).toEqual([{ total: '3.000' }, { total: '10.500' }]);
      });

      it('adds a foreign key and refuses the rows that break it', async () => {
         const foreign = { schema: 'main', table: 'orders', field: 'customer', refTable: 'customers', refField: 'id', constraintName: 'fk', onUpdate: 'NO ACTION', onDelete: 'NO ACTION' };
         await alter('orders', { foreignChanges: { ...none(), additions: [foreign] }, tableStructure: { foreigns: [foreign] } });

         expect(await client.getKeyUsage(ref)).toMatchObject([{ field: 'customer', refTable: 'customers', refField: 'id' }]);
         await expect(client.raw('INSERT INTO orders (customer, total) VALUES (99, 1)')).rejects.toThrow(/foreign key/i);
         await client.raw('INSERT INTO orders (customer, total) VALUES (1, 1)');
         expect((await client.raw('SELECT max(id) AS id FROM orders')).rows).toEqual([{ id: 4 }]);
      });

      it('explains why a table referenced by others can\'t be changed, and still adds columns to it', async () => {
         const { fields } = await client.getTableDefinition({ schema: 'main', table: 'customers' });
         const renamed = { ...fields[0], orgName: 'id', name: 'code' };
         await expect(alter('customers', { changes: [renamed], tableStructure: { fields: [renamed] } })).rejects.toThrow(/foreign keys to it \("orders"\)/);

         const added = { ...fields[0], name: 'note', type: 'VARCHAR', nullable: true, default: null as string, order: 2 };
         await alter('customers', { additions: [added], tableStructure: { fields: [fields[0], added] } });
         expect((await client.getTableColumns({ schema: 'main', table: 'customers' })).map((c: { name: string }) => c.name)).toEqual(['id', 'note']);
      });

      it('leaves the table as it was when a change fails', async () => {
         const before = await client.getTableDll(ref);
         const { fields } = await client.getTableDefinition(ref);
         const customer = { ...fields[1], orgName: 'customer', nullable: false };
         await expect(alter('orders', { changes: [customer], tableStructure: { fields: [fields[0], customer, fields[2]] } })).rejects.toThrow(/NOT NULL/i);

         expect(await client.getTableDll(ref)).toBe(before);
         expect((await client.getStructure(new Set(['main'])))[0].tables.map((t: { name: string }) => t.name)).toEqual(['customers', 'orders', 'totals']);
      });
   });

   describe.sequential('origin of the result columns', () => {
      const fieldsOf = async (sql: string) => {
         const { fields } = await client.raw(sql, { nest: true, details: true, schema: 'main' });
         return fields.map((field: { orgTable: string | null; orgName: string; key?: string }) => [field.orgTable, field.orgName, field.key]);
      };

      beforeAll(() => client.raw('CREATE TABLE o (id INTEGER PRIMARY KEY, name VARCHAR); INSERT INTO o VALUES (1, \'a\'); CREATE SCHEMA other; CREATE TABLE other.o (x INTEGER)'));

      it('is known for the reads of one table', async () => {
         expect(await fieldsOf('SELECT * FROM o')).toEqual([['o', 'id', 'pri'], ['o', 'name', undefined]]);
         expect(await fieldsOf('FROM o WHERE id = 1')).toEqual([['o', 'id', 'pri'], ['o', 'name', undefined]]);
         expect(await fieldsOf('SELECT name AS n, ID FROM main.o AS t ORDER BY 1')).toEqual([['o', 'name', undefined], ['o', 'id', 'pri']]);
         expect(await fieldsOf('SELECT x FROM other.o')).toEqual([['o', 'x', undefined]]);
      });

      it('is empty for what can\'t be edited', async () => {
         for (const sql of ['SELECT upper(name) AS name FROM o', 'SELECT a.name FROM o a JOIN o b USING (id)', 'SELECT name FROM o GROUP BY name', 'SELECT DISTINCT name FROM o', 'WITH o AS (SELECT 2 AS id) SELECT id FROM o', 'SELECT name FROM (SELECT * FROM o)', 'SELECT name FROM o UNION ALL SELECT name FROM o'])
            expect((await fieldsOf(sql)).map(([table]: [string | null]) => table), sql).toEqual([null]);
      });
   });

   it('reads nested values as text that gives back the same value when written', async () => {
      const values = {
         list: '[\'it\'\'s\', \'a, b\', \'q"x\', \'back\\slash\', NULL, \'NULL\', \'\', \' sp \', \'[x]\', \'new\nline\']',
         struct: '{\'a\': \'it\'\'s\', \'b "c\': [1, NULL], \'d\': DATE \'2024-01-02\', \'n\': {\'x\': \'}\'}}',
         map: 'MAP {\'k\'\'1 = \': \'v\'\'1\', \'k2\': NULL}',
         numbers: '[1.5::DOUBLE, \'nan\'::DOUBLE, \'-infinity\'::DOUBLE]',
         times: '[TIMESTAMP \'2024-01-01 10:00:00.123\', \'infinity\'::TIMESTAMP]',
         blobs: '[\'\\x00a\\xFF\\x27\'::BLOB]',
         array: '[[1, 2], [3, 4]]::INTEGER[2][2]',
         empty: '[]::INTEGER[]'
      };
      for (const [name, sql] of Object.entries(values)) {
         const { rows: [{ v, t }] } = await client.raw(`SELECT ${sql} AS v, typeof(${sql}) AS t`, { split: false });
         const { rows: [{ same }] } = await client.raw(`SELECT CAST(${client.dialect.quoteString(v)} AS ${t}) IS NOT DISTINCT FROM ${sql} AS same`, { split: false });
         expect(same, `${name}: ${v}`).toBe(true);
      }
   });

   it('edits a list from the results grid', async () => {
      const ipc = fakeIpc();
      tables({ duck: client }, ipc.ipc);
      await client.raw('CREATE TABLE lists (id INTEGER PRIMARY KEY, tags VARCHAR[]); INSERT INTO lists VALUES (1, [\'a\'])');
      const { fields } = await client.raw('SELECT * FROM lists', { nest: true, details: true, schema: 'main' });

      const result = await ipc.invoke('update-table-cell', {
         uid: 'duck', schema: 'main', table: 'lists', primary: 'id', id: 1, field: 'tags', type: fields[1].type, content: '[\'l\\\'uno\', \'due\']', row: {}, orgRow: {}
      });
      expect(result).toMatchObject({ status: 'success' });
      expect((await client.raw('SELECT tags[1] AS first, len(tags) AS n FROM lists')).rows).toEqual([{ first: 'l\'uno', n: 2 }]);
   });

   it('keeps the connection usable after a truncated result and returns every result of a script', async () => {
      const results = await client.raw('FROM range(100000); SELECT 1 AS a', { maxRows: 10, tabUid: 'script', schema: 'main' });
      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({ truncated: true });
      expect(results[0].rows).toHaveLength(10);
      expect(results[1].rows).toEqual([{ a: 1 }]);
   });

   it('keeps the transaction of the tab after several queries, and after one typed by the user', async () => {
      const tab = { tabUid: 'tx', autocommit: false, schema: 'main' };
      await client.raw('CREATE TABLE tx (a INTEGER)');
      await client.raw('INSERT INTO tx VALUES (1)', tab);
      await client.raw('INSERT INTO tx VALUES (2)', tab);
      await client.raw('COMMIT', tab);
      await client.raw('INSERT INTO tx VALUES (3)', tab);
      await expect(client.raw('SELECT * FROM nope', tab)).rejects.toThrow();
      await client.rollbackTab('tx');
      expect((await client.raw('SELECT * FROM tx ORDER BY a', tab)).rows).toEqual([{ a: 1 }, { a: 2 }]);
      await client.destroyConnectionToCommit('tx');
   });

   it('disconnects while a query runs', async () => {
      const other = await connect(false, 'other');
      const running = other.raw('SELECT max(a.range * b.range) FROM range(10000000) a, range(1000000) b', { tabUid: 'slow' }).catch((err: Error) => err);
      await new Promise(resolve => setTimeout(resolve, 200));
      await other.destroy();
      expect(String(await running)).toMatch(/interrupt/i);
      expect((await client.raw('SELECT 1 AS a')).rows).toEqual([{ a: 1 }]); // The database is still open for the first one
   });

   it('refuses to open in read only mode a file open for writing, and opens it once closed', async () => {
      await expect(connect(true)).rejects.toThrow(/already open in read-write mode/);
      await client.destroy();
      const readonly = await connect(true);
      await expect(readonly.raw('CREATE TABLE no (a INTEGER)')).rejects.toThrow(/read-only/i);
      await readonly.destroy();
      client = await connect();
   });

   it('does not create the file of a wrong path', async () => {
      const missing = path.join(os.tmpdir(), 'antares-missing.duckdb');
      const wrong = createClient({ client: 'duckdb', uid: 'wrong', params: { databasePath: missing, readonly: false } as never });
      await expect(wrong.connect()).rejects.toThrow(/does not exist/);
      expect(fs.existsSync(missing)).toBe(false);
   });

   describe.sequential('export and import in the main process', () => {
      /** Types of the messages received, until the last one */
      const run = (worker: LocalTransfer, init: unknown, onMessage?: (type: string) => void) => new Promise<string[]>((resolve, reject) => {
         const received: string[] = [];
         worker.on('error', reject);
         worker.on('message', ({ type, payload }: { type: string; payload: unknown }) => {
            received.push(type);
            onMessage?.(type);
            if (type === 'error' || type === 'query-error') reject(new Error(JSON.stringify(payload)));
            if (type === 'end' || type === 'cancel') resolve(received);
         });
         worker.postMessage(init);
      });

      const exportInit = (table: string) => {
         const tables = [{ table, includeStructure: true, includeContent: true, includeDropStatement: true }];
         return {
            type: 'init',
            client: { name: 'duckdb', config: { databasePath, readonly: false } },
            tables,
            options: { schema: 'main', tables, includes: {}, outputFormat: 'sql', outputFile: dump, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' }
         };
      };

      it('exports and imports while the database is open', async () => {
         expect((await run(new LocalTransfer(createExportTask), exportInit('o'))).at(-1)).toBe('end');
         const types = await run(new LocalTransfer(createImportTask), {
            type: 'init', dbConfig: { databasePath, readonly: false }, options: { uid: 'it', type: 'duckdb', schema: 'other', file: dump }
         });
         expect(types.at(-1)).toBe('end');
         expect((await client.raw('SELECT * FROM other.o')).rows).toEqual([{ id: 1, name: 'a' }]);
      });

      it('cancels an export, deleting the file', async () => {
         await client.raw('CREATE TABLE big AS SELECT range AS id, \'row\' AS s FROM range(2000000)');
         fs.rmSync(dump, { force: true });
         const worker = new LocalTransfer(createExportTask);
         let cancelled = false;
         const types = await run(worker, exportInit('big'), () => {
            if (cancelled) return;
            cancelled = true;
            setTimeout(() => worker.postMessage({ type: 'cancel' }), 50);
         });
         expect(types.at(-1)).toBe('cancel');
         expect(fs.existsSync(dump)).toBe(false);
      }, 30000);
   });
});
