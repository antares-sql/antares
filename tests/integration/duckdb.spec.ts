/** Behaviors of DuckDB that differ from the other engines */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { LocalTransfer } from '../../src/main/workers/LocalTransfer';
import { createExportTask, createImportTask } from '../../src/main/workers/transferTask';
import { fakeIpc } from '../helpers/fakeIpc';
import { createClient } from '../helpers/loadedEngines';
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

   describe.sequential('tables created again', () => {
      /** Rows of the table after a dump with the options of the app, imported in a new database */
      const reimport = async (table: string) => {
         const tables = [{ table, includeStructure: true, includeContent: true, includeDropStatement: true }];
         const worker = new LocalTransfer(createExportTask);
         await new Promise((resolve, reject) => {
            worker.on('error', reject);
            worker.on('message', ({ type, payload }: { type: string; payload: unknown }) => {
               if (type === 'error') reject(new Error(JSON.stringify(payload)));
               if (type === 'end') resolve(null);
            });
            worker.postMessage({
               type: 'init',
               client: { name: 'duckdb', config: { databasePath, readonly: false } },
               tables,
               options: { schema: 'main', tables, includes: {}, outputFormat: 'sql', outputFile: dump, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' }
            });
         });

         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const target: any = createClient({ client: 'duckdb', uid: `reimport-${table}`, params: { databasePath: ':memory:', readonly: false } as never });
         await target.connect();
         try {
            await target.raw(fs.readFileSync(dump, 'utf8'));
            return { rows: (await target.raw(`SELECT * FROM ${table} ORDER BY ALL`)).rows, ddl: (await target.raw('SELECT sql FROM duckdb_tables()')).rows[0].sql };
         }
         finally {
            await target.destroy();
         }
      };

      beforeAll(async () => {
         await client.raw('CREATE TABLE plain AS SELECT 1 AS id');
         await client.raw('CREATE TABLE staff (id INTEGER PRIMARY KEY, boss INTEGER REFERENCES staff (id), name VARCHAR)');
         await client.raw('INSERT INTO staff VALUES (1, NULL, \'a\')');
         await client.raw('INSERT INTO staff VALUES (2, 1, \'b\')');
         await client.raw('CREATE TABLE collated (name VARCHAR COLLATE NOCASE, n INTEGER)');
      });

      it('imports the rows of an ordinary table', async () => {
         expect((await reimport('plain')).rows).toEqual([{ id: 1 }]);
      });

      // DuckDB checks the foreign keys before the rows of the same INSERT are in the table
      it('imports the rows of a table that references itself', async () => {
         expect((await reimport('staff')).rows).toHaveLength(2);
      });

      it('moves a column of a table that references itself', async () => {
         await client.raw('INSERT INTO staff VALUES (4, NULL, \'d\')');
         await client.raw('INSERT INTO staff VALUES (3, 4, \'c\')');
         await client.raw('INSERT INTO staff VALUES (5, 3, \'e\')');
         const { fields } = await client.getTableDefinition({ schema: 'main', table: 'staff' });
         const boss = { ...fields[1], orgName: 'boss', name: 'the "boss"' };
         const foreign = { ...(await client.getKeyUsage({ schema: 'main', table: 'staff' }))[0], field: boss.name };
         await alter('staff', { changes: [boss], tableStructure: { name: 'staff 2', fields: [fields[0], fields[2], boss], foreigns: [foreign] } });

         const rows = [[1, 'a', null], [2, 'b', 1], [3, 'c', 4], [4, 'd', null], [5, 'e', 3]].map(([id, name, parent]) => ({ id, name, 'the "boss"': parent }));
         expect((await client.raw('SELECT * FROM "staff 2" ORDER BY id')).rows).toEqual(rows);
         await expect(client.raw('INSERT INTO "staff 2" VALUES (9, \'x\', 8)')).rejects.toThrow(/foreign key/i);
      });

      it('adds a foreign key to the table itself, only if its rows respect it', async () => {
         await client.raw(`CREATE TABLE tree (a INTEGER, b INTEGER, pa INTEGER, pb INTEGER, PRIMARY KEY (a, b));
            INSERT INTO tree VALUES (3, 1, 2, 1), (2, 1, 1, 1), (1, 1, NULL, 1), (4, 1, 4, 1)`);
         const ref = { schema: 'main', table: 'tree' };
         const foreigns = [['pa', 'a'], ['pb', 'b']].map(([field, refField]) => ({ ...ref, field, refTable: 'tree', refField, constraintName: 'fk', onUpdate: 'NO ACTION', onDelete: 'NO ACTION' }));
         const addKey = () => alter('tree', { foreignChanges: { ...none(), additions: foreigns }, tableStructure: { foreigns } });
         const before = await client.getTableDll(ref);

         await expect(addKey()).rejects.toThrow(/foreign key/i); // A row can't be its own parent
         expect(await client.getTableDll(ref)).toBe(before);
         expect((await client.raw('SELECT count(*) AS n FROM tree')).rows).toEqual([{ n: 4 }]);

         await client.raw('DELETE FROM tree WHERE a = 4');
         await addKey();
         expect((await client.raw('SELECT a, pa FROM tree ORDER BY a')).rows).toEqual([{ a: 1, pa: null }, { a: 2, pa: 1 }, { a: 3, pa: 2 }]);
         expect(await client.getKeyUsage(ref)).toHaveLength(2);
         expect((await client.getStructure(new Set(['main'])))[0].tables.map((t: { name: string }) => t.name)).not.toContain('Antares_tree_tmp');
      });

      // duckdb_columns() doesn't have the collation, only the SQL of the table does
      it('exports the collation of a column', async () => {
         expect((await reimport('collated')).ddl).toMatch(/COLLATE nocase/i);
      });

      it('keeps the collation of a column when the table is rebuilt', async () => {
         const { fields } = await client.getTableDefinition({ schema: 'main', table: 'collated' });
         await alter('collated', { tableStructure: { fields: [fields[1], fields[0]] } });
         expect((await client.raw('SELECT sql FROM duckdb_tables() WHERE table_name = \'collated\'')).rows[0].sql).toMatch(/COLLATE nocase/i);
      });

      it('changes the type of a column with a collation', async () => {
         const ref = { schema: 'main', table: 'collated' };
         const { fields } = await client.getTableDefinition(ref);
         expect(fields.map((field: { collation: string }) => field.collation)).toEqual([null, 'NOCASE']);
         const name = { ...fields[1], orgName: 'name', type: 'BLOB', collation: null as string };
         await alter('collated', { changes: [name], tableStructure: { fields: [fields[0], name] } });
         expect((await client.getTableColumns(ref))[1]).toMatchObject({ type: 'BLOB', collation: null });
      });
   });

   describe.sequential('macros', () => {
      const names = async () => (await client.getStructure(new Set(['macros'])))
         .find(({ name }: { name: string }) => name === 'macros').functions.map(({ name }: { name: string }) => name);
      const info = (func: string) => client.getFunctionInformations({ schema: 'macros', func });

      beforeAll(async () => {
         await client.raw(`CREATE SCHEMA macros; CREATE TYPE macros.mood AS ENUM ('a', 'b');
            CREATE MACRO macros.plain(a, b) AS a + b;
            CREATE MACRO macros.defaults(a, b INTEGER := 5, "select" := 'it''s, (x) := 1', d DECIMAL(10,2) := NULL, e := [1, 2], m macros.mood := NULL) AS a || b || "select";
            CREATE MACRO macros.many(a) AS a, (a, b := 2) AS (SELECT a + b);
            CREATE MACRO macros.many(n := 3) AS TABLE (SELECT i FROM range(n) t(i)), (n, m) AS TABLE (SELECT n AS i);
            CREATE MACRO macros."We ird"("my p") AS "my p" + 1;
            CREATE MACRO macros.none() AS 42`);
      });

      it('lists them, also a scalar and a table one with the same name', async () => {
         expect(await names()).toEqual(['We ird', 'defaults', 'many', 'many (table)', 'none', 'plain']);
      });

      it('reads what is needed to create them again', async () => {
         expect(await info('plain')).toMatchObject({ sql: '(a, b) AS a + b', returns: '', parameters: [{ name: 'a', type: null }, { name: 'b' }] });
         expect((await info('defaults')).sql).toMatchInlineSnapshot('"(a, b INTEGER := 5, "select" := \'it\'\'s, (x) := 1\', d DECIMAL(10,2) := NULL, e := "system".main.list_value(1, 2), m ENUM(\'a\', \'b\') := NULL) AS (a || b) || "select""');
         expect((await info('many')).sql).toMatchInlineSnapshot(`
           "(a) AS a,
           (a, b := 2) AS (SELECT (a + b))"
         `);
         expect(await info('many (table)')).toMatchObject({ name: 'many', returns: 'TABLE' });
         expect((await info('many (table)')).sql).toMatchInlineSnapshot(`
           "(n := 3) AS TABLE
           (SELECT i FROM "range"(n) AS t(i)),
           (n, m) AS TABLE
           (SELECT n AS i)"
         `);
         expect((await info('We ird')).sql).toBe('("my p") AS "my p" + 1');
         expect((await info('none')).sql).toBe('() AS 42');
      });

      it('saves every macro as it was read', async () => {
         for (const name of await names()) {
            const before = await info(name);
            await client.alterFunction({ func: { ...before, schema: 'macros', oldName: before.name, comment: 'it\'s me' } });
            expect(await info(name)).toEqual({ ...before, comment: 'it\'s me' });
         }
         expect((await client.raw('SELECT macros.many(1, b := 5) AS n')).rows).toEqual([{ n: 6 }]);
      });

      it('renames a macro and makes it return a table', async () => {
         const before = await info('plain');
         await client.alterFunction({ func: { ...before, schema: 'macros', name: 'renamed', oldName: 'plain', sql: '(a) -- as table\n AS TABLE SELECT a AS x' } });
         expect(await names()).not.toContain('plain');
         expect(await info('renamed')).toMatchObject({ returns: 'TABLE', parameters: [{ name: 'a' }] });
      });

      it('changes nothing when the new definition is wrong', async () => {
         const before = await info('renamed');
         await expect(client.alterFunction({ func: { ...before, schema: 'macros', oldName: 'renamed', sql: '(a) AS a +' } })).rejects.toThrow(/syntax error/i);
         expect(await info('renamed')).toEqual(before);
      });

      it('deletes them', async () => {
         await client.dropFunction({ schema: 'macros', func: 'many (table)' });
         expect(await names()).toContain('many');
         await client.dropFunction({ schema: 'macros', func: 'many' });
         expect(await names()).not.toContain('many');
      });
   });

   describe.sequential('sequences', () => {
      const schema = 'seqs';
      const info = (sequence: string) => client.getSequenceInformations({ schema, sequence });
      const next = async (sequence: string) => Number((await client.raw(`SELECT nextval('seqs.${sequence}') AS n`)).rows[0].n);

      beforeAll(async () => {
         await client.raw('CREATE SCHEMA seqs');
         await client.createSequence({ schema, name: 'plain', comment: '', nextValue: '', increment: '1', minValue: '', maxValue: '', cycle: false });
         await client.createSequence({ schema, name: 'ids', comment: 'it\'s ids', nextValue: '10', increment: '5', minValue: '-9223372036854775807', maxValue: '9223372036854775806', cycle: true });
         await client.raw(`CREATE TABLE seqs.t (id INTEGER DEFAULT nextval('seqs.ids') PRIMARY KEY, other INTEGER DEFAULT (nextval('"seqs"."ids"') * 2), x INTEGER);
            CREATE INDEX t_x ON seqs.t (x); INSERT INTO seqs.t (x) VALUES (1);
            CREATE TABLE u (id INTEGER DEFAULT nextval('seqs.ids'), ids INTEGER)`);
      });

      it('lists and reads them', async () => {
         const structure = await client.getStructure(new Set([schema]));
         expect(structure.find(({ name }: { name: string }) => name === schema).sequences).toEqual([{ name: 'ids' }, { name: 'plain' }]);
         expect(await info('plain')).toMatchObject({ nextValue: '1', increment: '1', minValue: '1', maxValue: '9223372036854775807', cycle: false, usedBy: [] });
         expect(await info('ids')).toEqual({
            schema,
            name: 'ids',
            comment: 'it\'s ids',
            nextValue: '20',
            increment: '5',
            minValue: '-9223372036854775807',
            maxValue: '9223372036854775806',
            cycle: true,
            usedBy: ['main.u.id', 't.id', 't.other']
         });
      });

      it('changes only the comment without creating it again', async () => {
         const original = await info('plain');
         await client.alterSequence({ sequence: { ...original, comment: 'new' }, original });
         expect(await info('plain')).toEqual({ ...original, comment: 'new' });
      });

      it('restarts and renames one used by tables', async () => {
         const original = await info('ids');
         await client.alterSequence({ sequence: { ...original, name: 'new ids', nextValue: '100' }, original });
         await client.raw('INSERT INTO seqs.t (x) VALUES (2); INSERT INTO u (ids) VALUES (1)');
         expect((await client.raw('SELECT id, other FROM seqs.t ORDER BY x')).rows[1]).toEqual({ id: 100, other: 210 });
         expect((await client.raw('SELECT id FROM u')).rows).toEqual([{ id: 110 }]);
         expect(await info('new ids')).toMatchObject({ comment: 'it\'s ids', usedBy: ['main.u.id', 't.id', 't.other'] });
      });

      it('goes on from the last value, also if taken after it was read', async () => {
         const original = await info('plain');
         expect(await next('plain')).toBe(1);
         await client.alterSequence({ sequence: { ...original, maxValue: '1000' }, original });
         expect(await next('plain')).toBe(2);
      });

      it('refuses wrong numbers and leaves the sequence as it was when a change fails', async () => {
         const original = await info('plain');
         await expect(client.alterSequence({ sequence: { ...original, increment: '1; DROP TABLE u' }, original })).rejects.toThrow(/whole number/);
         await expect(client.alterSequence({ sequence: { ...original, increment: '0' }, original })).rejects.toThrow();
         expect(await info('plain')).toEqual(original);
      });

      it('refuses to delete one used by tables, without suggesting to delete them too', async () => {
         const error = await client.dropSequence({ schema, sequence: 'new ids' }).catch((err: Error) => err);
         expect(error.message).toMatch(/table "t" depends on/);
         expect(error.message).not.toMatch(/CASCADE/);
         await client.dropSequence({ schema, sequence: 'plain' });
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

   it('reads the triggers as they are while another connection reads them', async () => {
      const COUNT = 200;
      const other = await connect(false, 'it-triggers');
      try {
         await client.createSchema({ name: 'many_triggers' });
         await client.raw('CREATE TABLE many_triggers.log (id INTEGER)', { split: false });
         await client.raw('CREATE TABLE many_triggers.t (id INTEGER)', { split: false });
         for (let i = 0; i < COUNT; i++)
            await client.raw(`CREATE TRIGGER tr${i} AFTER INSERT ON many_triggers.t FOR EACH STATEMENT INSERT INTO many_triggers.log (id) VALUES (60)`, { split: false });

         const texts = new Set<string>();
         for (let i = 0; i < 250; i++) {
            const reads = await Promise.all([client, other, client, other, client, other].map(reader => reader.getTriggers('many_triggers')));
            for (const { sql } of reads.flat()) texts.add(sql);
         }
         expect([...texts]).toEqual(['FOR EACH STATEMENT INSERT INTO many_triggers.log (id) (VALUES (60))']);
      }
      finally {
         await other.destroy();
         await client.dropSchema({ database: 'many_triggers' });
      }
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

      const result = await ipc.invoke('update-table-rows', {
         uid: 'duck', schema: 'main', table: 'lists', primary: 'id', rows: [{ orgRow: { id: 1 }, cells: [{ field: 'tags', type: fields[1].type, content: '[\'l\\\'uno\', \'due\']' }] }]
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
