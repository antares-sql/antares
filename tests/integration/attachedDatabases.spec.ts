/** Databases attached to a DuckDB connection: files and servers of the saved connections */
import Database = require('better-sqlite3');
import { ConnectionParams } from 'common/interfaces/antares';
import { MEMORY_DATABASE } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import database from '../../src/main/ipc-handlers/database';
import { clientStructureReader } from '../../src/main/libs/ai/mcp/structureReader';
import { DuckDBClient } from '../../src/main/libs/clients/DuckDBClient';
import { PG_VARIABLES } from '../../src/main/libs/db/engines/duckdb/DuckDBAttached';
import { fakeIpc } from '../helpers/fakeIpc';
import { createClient } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';

const hasEngine = (name: string) => getTestEngines().some(engine => engine.name === name);

/* eslint-disable @typescript-eslint/no-explicit-any */
describe.runIf(hasEngine('duckdb'))('databases attached to duckdb', () => {
   let dir: string;
   let db: DuckDBClient;
   let logs: string[];
   let uid = 0;
   const open: DuckDBClient[] = [];

   const connect = async (databasePath = MEMORY_DATABASE, readonly = false) => {
      const client = createClient({
         client: 'duckdb',
         uid: `C:attach-${++uid}`,
         params: { databasePath, readonly } as never,
         logger: ((log: { content: string }) => logs.push(log.content)) as never
      }) as unknown as DuckDBClient;
      await client.connect();
      open.push(client);
      return client;
   };

   const structure = async (schemas: string[] = []): Promise<any[]> => await db.getStructure(new Set(schemas));
   const names = async () => (await structure()).map(schema => schema.name);
   const tableNames = async (schema: string) =>
      (await structure([schema])).find(({ name }) => name === schema).tables.map((table: { name: string }) => table.name);
   const rows = async (sql: string, args = {}) => ((await db.raw(sql, args)) as any).rows;

   let shop: string;
   let legacy: string;

   beforeAll(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-attach-'));
      logs = [];
      shop = path.join(dir, 'shop l\'anno.duckdb');
      fs.copyFileSync(await (async () => {
         const file = path.join(dir, 'source.duckdb');
         const { createDatabaseFile } = await import('../../src/main/libs/db/engines/duckdb/DuckDBConnections');
         await createDatabaseFile(file);
         const client = await connect(file);
         await client.raw('CREATE SCHEMA sales');
         await client.raw('CREATE TABLE customers AS SELECT 1 AS id, \'Ada\' AS name; CREATE TABLE sales.orders AS SELECT 1 AS customer, 10 AS total; CREATE VIEW names AS SELECT name FROM customers');
         await client.destroy();
         return file;
      })(), shop);

      legacy = path.join(dir, 'legacy.sqlite');
      const sqlite = new Database(legacy);
      sqlite.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, customer INTEGER NOT NULL, body TEXT); INSERT INTO notes (customer, body) VALUES (1, \'ciao\')');
      sqlite.close();
   });
   afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

   beforeEach(async () => {
      logs = [];
      db = await connect();
      await db.raw('CREATE TABLE local AS SELECT 1 AS id');
   });
   afterEach(async () => {
      for (const client of open.splice(0)) await client.destroy();
   });

   it('shows the schemas of a file next to the ones of the connected database', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });

      expect(await names()).toEqual(['main', 'shop', 'shop.sales']);
      expect(await tableNames('shop')).toEqual(['customers', 'names']);
      expect(await tableNames('shop.sales')).toEqual(['orders']);
      expect(await tableNames('main')).toEqual(['local']);
      const [main, attached] = await structure();
      expect(main).not.toHaveProperty('attached');
      expect(attached.attached).toEqual({ name: 'shop', type: 'duckdb', file: shop });
   });

   it('reads the tables as the ones of the connected database', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await names();

      const ref = { schema: 'shop.sales', table: 'orders' };
      expect((await db.getTableColumns(ref)).map(({ name, schema }) => `${schema}.${name}`)).toEqual(['shop.sales.customer', 'shop.sales.total']);
      expect(await db.getTableApproximateCount(ref)).toBe(1);
      const { rows: orders, fields } = await db.select('*').schema('shop.sales').from('orders').limit(10).run({ details: true, schema: 'shop.sales' }) as any;
      expect(orders).toEqual([{ customer: 1, total: 10 }]);
      expect(fields.map((field: any) => field.table)).toEqual([null, null]); // Nothing to edit
      // A tab with the schema selected
      expect(await rows('SELECT total FROM orders', { tabUid: 'T:1', schema: 'shop.sales' })).toEqual([{ total: 10 }]);
      expect(await rows('SELECT id FROM local', { tabUid: 'T:1', schema: 'main' })).toEqual([{ id: 1 }]);
   });

   it('can only be read', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await expect(db.raw('DELETE FROM shop.customers')).rejects.toThrow(/read.only/i);
   });

   it('reads SQLite files, joined with the others', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await db.attachDatabase({ name: 'legacy', file: legacy });

      expect(await tableNames('legacy')).toEqual(['notes']);
      expect(await rows('SELECT name, total, body FROM shop.customers c JOIN shop.sales.orders o ON o.customer = c.id JOIN legacy.notes n ON n.customer = c.id'))
         .toEqual([{ name: 'Ada', total: 10, body: 'ciao' }]);
   });

   it('refuses the names already used, and leaves no trace of a failure', async () => {
      await db.createSchema({ name: 'archive' });
      await db.attachDatabase({ name: 'shop', file: shop });
      for (const name of ['archive', 'MAIN', 'Shop', 'memory', 'temp', ' '])
         await expect(db.attachDatabase({ name, file: legacy })).rejects.toThrow(/name/);

      const text = path.join(dir, 'not a database.db');
      fs.writeFileSync(text, 'plain text, long enough to have a header to read'.repeat(100));
      for (const file of [path.join(dir, 'missing.sqlite'), path.join(dir, 'missing.duckdb'), text])
         await expect(db.attachDatabase({ name: 'other', file })).rejects.toThrow();
      expect(fs.existsSync(path.join(dir, 'missing.duckdb'))).toBe(false);
      const json = path.join(dir, 'data.json');
      fs.writeFileSync(json, '[]');
      await expect(db.attachDatabase({ name: 'other', file: json })).rejects.toThrow(/is not a database/);
      expect(await names()).toEqual(['archive', 'main', 'shop', 'shop.sales']);
   });

   it('a schema named like an attached database is still reachable', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await db.raw('CREATE SCHEMA memory.shop; CREATE TABLE memory.shop.mine AS SELECT 5 AS id');
      expect(await names()).toEqual(['main', 'shop', 'shop.main', 'shop.sales']);
      expect(await tableNames('shop')).toEqual(['mine']);
      expect(await tableNames('shop.main')).toEqual(['customers', 'names']);
      expect(await db.getTableApproximateCount({ schema: 'shop', table: 'mine' })).toBe(1);
      expect(await db.getTableApproximateCount({ schema: 'shop.main', table: 'customers' })).toBe(1);
   });

   it('detaches a database in use: its tabs go back to the connected one', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await names();
      expect(await rows('SELECT name FROM customers', { tabUid: 'T:1', schema: 'shop' })).toEqual([{ name: 'Ada' }]);
      await db.raw('USE shop.sales', { tabUid: 'T:2' });
      await db.raw('SELECT * FROM shop.customers', { tabUid: 'T:3', autocommit: false });
      await db.raw('SELECT * FROM customers', { schema: 'shop' }); // As the data of a table, in a connection of the app

      await db.detachDatabase({ name: 'shop' });

      expect(await names()).toEqual(['main']);
      for (const tabUid of ['T:1', 'T:2']) {
         expect(await rows('SELECT id FROM local', { tabUid })).toEqual([{ id: 1 }]);
         expect(await rows('SELECT id FROM local', { tabUid, schema: 'main' })).toEqual([{ id: 1 }]);
      }
      await db.commitTab('T:3');
      await expect(db.raw('SELECT 1', { tabUid: 'T:1', schema: 'shop.sales' })).rejects.toThrow('Schema "shop.sales" not found');
   });

   it('follows the databases attached and detached by the statements of the user', async () => {
      await db.raw(`ATTACH '${shop.replaceAll('\'', '\'\'')}' AS mine (READ_ONLY)`, { tabUid: 'T:1' });
      expect(await names()).toEqual(['main', 'mine', 'mine.sales']);
      await db.raw('USE mine', { tabUid: 'T:2' });
      await db.raw('DETACH mine', { tabUid: 'T:1' });
      expect(await names()).toEqual(['main']);
      expect(await rows('SELECT id FROM local', { tabUid: 'T:2' })).toEqual([{ id: 1 }]);
   });

   it('a file is open for writing in one place only', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await expect(connect(shop)).rejects.toThrow(/attached to another connection/);
      await db.detachDatabase({ name: 'shop' });

      const writer = await connect(shop);
      await expect(writer.attachDatabase({ name: 'self', file: shop })).rejects.toThrow(/connected database/);
      await expect(db.attachDatabase({ name: 'shop', file: shop })).rejects.toThrow(/already open/);
   });

   it('AI agents see only the connected database', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      const reader = clientStructureReader(db as never);
      expect(await reader.listSchemas()).toEqual(['main']);
      expect(await reader.listTables('shop')).toEqual([]);
   });

   it('is available to the renderer', async () => {
      const { ipc, invoke } = fakeIpc();
      database({ c: db as never }, ipc);
      await expect(invoke('attach-database', { uid: 'c', name: 'shop', file: shop })).resolves.toMatchObject({ status: 'success' });
      await expect(invoke('get-attached-databases', 'c')).resolves.toMatchObject({ response: [{ name: 'shop' }] });
      await expect(invoke('attach-database', { uid: 'c', name: 'shop', file: shop })).resolves.toMatchObject({ status: 'error' });
      await expect(invoke('detach-database', { uid: 'c', name: 'shop' })).resolves.toMatchObject({ status: 'success' });
      await expect(invoke('get-attached-databases', 'c')).resolves.toMatchObject({ response: [] });
   });

   const server = (client: string, port: number, user: string, more = {}) =>
      ({ client, host: '127.0.0.1', port, user, password: 'antares', ssl: false, ...more }) as unknown as ConnectionParams;

   // Each extension has its own OpenSSL: they crashed the process where the system configuration loads an engine (Flatpak)
   it.runIf(hasEngine('pg') && hasEngine('mysql'))('servers of different engines work together', async () => {
      await db.attachDatabase({ name: 'pg_server', connection: server('pg', 55432, 'postgres', { database: 'antares_test' }) });
      await db.attachDatabase({ name: 'mysql_server', connection: server('mysql', 33306, 'root') });
      expect((await db.getAttachedDatabases()).map(({ type }) => type)).toEqual(['mysql', 'postgres']);
      expect(await rows('SELECT * FROM postgres_query(\'pg_server\', \'SELECT 1 AS a\'), mysql_query(\'mysql_server\', \'SELECT 2 AS b\')')).toHaveLength(1);
   });

   // The library has its own copy of the environment: this checks that it accepts what cancels the variables
   it.runIf(hasEngine('pg'))('a server is attached also with the variables of psql set', async () => {
      for (const name of Object.keys(PG_VARIABLES)) vi.stubEnv(name, 'other');
      try {
         await db.attachDatabase({ name: 'pg_env', connection: server('pg', 55432, 'postgres', { database: 'antares_test' }) });
      }
      finally {
         vi.unstubAllEnvs();
      }
      expect(await rows('SELECT * FROM postgres_query(\'pg_env\', \'SELECT current_database()::text AS name\')')).toEqual([{ name: 'antares_test' }]);
   });

   describe.each([
      { engine: 'pg', connection: server('pg', 55432, 'postgres', { database: 'antares_test' }), schema: 'antares_attach', quote: '"' },
      { engine: 'mysql', connection: server('mysql', 33306, 'root'), schema: 'antares_attach', quote: '`' },
      { engine: 'mariadb', connection: server('maria', 33307, 'root'), schema: 'antares_attach', quote: '`' }
   ].filter(({ engine }) => getTestEngines().some(({ name }) => name === engine || (engine === 'mariadb' && name === 'maria'))))('server: $engine', ({ connection, schema }) => {
      let source: any;

      beforeAll(async () => {
         source = createClient({ client: connection.client, params: { ...connection, ssl: undefined } as never });
         await source.connect();
         await source.raw(`DROP SCHEMA IF EXISTS ${schema}${connection.client === 'pg' ? ' CASCADE' : ''}`);
         await source.raw(`CREATE SCHEMA ${schema}`);
         await source.raw(`CREATE TABLE ${schema}.people (id INTEGER PRIMARY KEY, name VARCHAR(20) NOT NULL)`);
         await source.raw(`INSERT INTO ${schema}.people VALUES (1, 'Ada'), (2, 'Bob')`);
      });
      afterAll(async () => {
         await source.raw(`DROP SCHEMA ${schema}${connection.client === 'pg' ? ' CASCADE' : ''}`);
         await source.destroy();
      });

      it('reads the schemas of the user, joined with the local tables', async () => {
         await db.attachDatabase({ name: 'remote', connection });
         const all = await names();
         const name = `remote.${schema}`;
         expect(all).toContain(name);
         expect(all.filter(schemaName => /pg_catalog|information_schema|pg_toast|performance_schema|\.sys$|\.mysql$/.test(schemaName))).toEqual([]);

         expect(await tableNames(name)).toEqual(['people']);
         const ref = { schema: name, table: 'people' };
         expect(await db.getTableApproximateCount(ref)).toBe(2);
         expect((await db.getTableColumns(ref)).map(column => column.name)).toEqual(['id', 'name']);
         expect(await rows(`SELECT name FROM local JOIN remote.${schema}.people USING (id)`)).toEqual([{ name: 'Ada' }]);
         await expect(db.raw(`DELETE FROM remote.${schema}.people`)).rejects.toThrow(/read.only/i);
      });

      it('a schema in use, by the app or by a tab, leaves everything else working', async () => {
         await db.attachDatabase({ name: 'remote', connection });
         const all = await names();
         const name = `remote.${schema}`;
         // As the data of a table opened from the tree
         const { rows: people } = await db.select('*').schema(name).from('people').limit(1).run({ details: true, schema: name }) as any;
         expect(people).toEqual([{ id: 1, name: 'Ada' }]);

         expect(await names()).toEqual(all);
         await db.attachDatabase({ name: 'shop', file: shop });
         await db.attachDatabase({ name: 'again', connection });
         expect(await names()).toEqual(expect.arrayContaining([...all, 'shop', `again.${schema}`]));

         const args = { tabUid: 'T:1', schema: name };
         expect(await rows('SELECT upper(name) AS name FROM people ORDER BY id', args)).toEqual([{ name: 'ADA' }, { name: 'BOB' }]);
         expect(await rows('SELECT current_schema() AS name', args)).toEqual([{ name: schema }]);
         expect(await rows('SELECT id FROM local', { tabUid: 'T:1', schema: 'main' })).toEqual([{ id: 1 }]);
      });

      it('a refresh shows the tables created on the server', async () => {
         await db.attachDatabase({ name: 'remote', connection });
         await names();
         const name = `remote.${schema}`;
         expect(await tableNames(name)).toEqual(['people']);
         await source.raw(`CREATE TABLE ${schema}.places (id INTEGER)`);
         try {
            expect(await tableNames(name)).toEqual(['people', 'places']);
         }
         finally {
            await source.raw(`DROP TABLE ${schema}.places`);
         }
      });

      it('never shows the password', async () => {
         const wrong = { ...connection, password: 'S3cret\'pass' };
         const error = await db.attachDatabase({ name: 'wrong', connection: wrong }).catch(err => String(err));
         expect(error).toMatch(/password authentication failed|Access denied/);
         expect(error).not.toContain('S3cret');
         await db.attachDatabase({ name: 'remote', connection });
         expect(logs.join('\n')).not.toMatch(/S3cret|'antares'/);
         expect(logs.join('\n')).toContain('CREATE OR REPLACE TEMPORARY SECRET "antares_remote" (...)');
         expect(JSON.stringify(await rows('SELECT * FROM duckdb_databases()'))).not.toContain('antares\'');
         expect(await rows('SELECT name FROM duckdb_secrets()')).toEqual([]);
      });

      it('a server that stops answering is detached, the connected database keeps working', async () => {
         const sockets = new Set<net.Socket>();
         const proxy = net.createServer(socket => {
            const target = net.connect(+connection.port, '127.0.0.1');
            for (const end of [socket, target]) {
               sockets.add(end);
               end.on('error', () => undefined);
            }
            socket.pipe(target).pipe(socket);
         });
         await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));

         await db.attachDatabase({ name: 'remote', connection: { ...connection, port: (proxy.address() as net.AddressInfo).port } });
         await db.attachDatabase({ name: 'shop', file: shop });
         expect(await names()).toContain(`remote.${schema}`);
         await db.raw('SELECT * FROM people', { schema: `remote.${schema}` });

         for (const socket of sockets) socket.destroy();
         await new Promise(resolve => proxy.close(resolve));

         expect(await names()).toEqual(['main', 'shop', 'shop.sales']);
         expect(await tableNames('main')).toEqual(['local']);
      });
   });
});
