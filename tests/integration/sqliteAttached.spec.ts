/** SQLite: tables of an attached database, also with the name of a table of the connected one */
import Database = require('better-sqlite3');
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { clientStructureReader } from '../../src/main/libs/ai/mcp/structureReader';
import { SQLiteClient } from '../../src/main/libs/clients/SQLiteClient';
import { createClient } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe.runIf(getTestEngines().some(engine => engine.name === 'sqlite'))('sqlite attached databases', () => {
   let dir: string;
   let shop: string;
   let db: SQLiteClient;
   const open: SQLiteClient[] = [];

   const connect = async (readonly = false) => {
      const client = createClient({
         client: 'sqlite',
         uid: 'C:attach-sqlite',
         params: { databasePath: path.join(dir, 'main.db'), readonly } as never,
         logger: ((): null => null) as never
      }) as unknown as SQLiteClient;
      await client.connect();
      open.push(client);
      return client;
   };
   const createFile = (name: string, sql: string) => {
      const file = path.join(dir, name);
      const handle = new Database(file);
      handle.exec(sql);
      handle.close();
      return file;
   };
   const rows = async (sql: string, args = {}) => ((await db.raw(sql, args)) as any).rows;
   const noChanges = { additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] };

   beforeEach(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-sqlite-attach-'));
      createFile('main.db', 'CREATE TABLE items (id INTEGER PRIMARY KEY, a TEXT); INSERT INTO items VALUES (1, \'main\');');
      shop = createFile('shop l\'anno.db', `
         CREATE TABLE items (code INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT);
         CREATE INDEX items_title ON items (title);
         CREATE TABLE parts (id INTEGER PRIMARY KEY, item INTEGER REFERENCES items (code) ON DELETE CASCADE);
         INSERT INTO items VALUES (7, 'shop'), (8, 'other');
         INSERT INTO parts VALUES (1, 7);
         CREATE TRIGGER items_log AFTER INSERT ON items BEGIN DELETE FROM parts WHERE id = 99; END;
      `);
      db = await connect();
   });
   afterEach(async () => {
      for (const client of open.splice(0)) await client.destroy();
      fs.rmSync(dir, { recursive: true, force: true });
   });

   describe('a table with the name of one of the connected database', () => {
      beforeEach(async () => {
         await db.raw(`ATTACH '${shop.replaceAll('\'', '\'\'')}' AS shop`, { split: false });
      });

      it('has its own structure', async () => {
         expect((await db.getTableColumns({ schema: 'shop', table: 'items' })).map(column => column.name)).toEqual(['code', 'title']);
         expect((await db.getTableColumns({ schema: 'main', table: 'items' })).map(column => column.name)).toEqual(['id', 'a']);
         expect((await db.getTableIndexes({ schema: 'shop', table: 'items' })).map(index => index.name)).toEqual(['PRIMARY', 'items_title']);
         expect(await db.getKeyUsage({ schema: 'shop', table: 'parts' })).toMatchObject([{ refTable: 'items', refField: 'code' }]);
      });

      it('is altered without touching the other one', async () => {
         const fields = await db.getTableColumns({ schema: 'shop', table: 'items' });
         const note = { ...fields[1], name: 'note', orgName: 'note' };
         await db.alterTable({
            schema: 'shop',
            table: 'items',
            additions: [note],
            changes: [],
            deletions: [],
            tableStructure: {
               name: 'items',
               fields: [...fields, note],
               foreigns: [],
               indexes: [{ name: 'PRIMARY', type: 'PRIMARY', fields: ['code'] }, { name: 'items_title', type: 'INDEX', fields: ['title'] }]
            },
            indexChanges: noChanges,
            foreignChanges: noChanges,
            checkChanges: noChanges,
            options: {}
         } as never);

         expect(await rows('SELECT * FROM shop.items')).toEqual([{ code: 7, title: 'shop', note: null }, { code: 8, title: 'other', note: null }]);
         expect(await rows('SELECT * FROM shop.parts')).toEqual([{ id: 1, item: 7 }]);
         expect(await rows('SELECT * FROM main.items')).toEqual([{ id: 1, a: 'main' }]);
         expect((await rows('SELECT name FROM shop.sqlite_master WHERE sql IS NOT NULL ORDER BY name')).map((row: any) => row.name))
            .toEqual(['items', 'items_log', 'items_title', 'parts', 'sqlite_sequence']);
         expect((await rows('SELECT name FROM main.sqlite_master')).map((row: any) => row.name)).toEqual(['items']);
      });
   });

   const attached = async () => (await db.getAttachedDatabases()).map(({ name }) => name);
   const tab = { tabUid: 'T1', autocommit: false };

   it('shows an attached database as such, with its tables', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });

      expect(await db.getAttachedDatabases()).toEqual([{ name: 'shop', type: 'sqlite', file: shop }]);
      const [main, other] = await db.getStructure(new Set(['main', 'shop'])) as any[];
      expect(main).not.toHaveProperty('attached');
      expect(other).toMatchObject({ name: 'shop', attached: { name: 'shop', type: 'sqlite', file: shop } });
      expect(other.tables.map((table: any) => table.name)).toEqual(['items', 'parts']);
      expect(await rows('SELECT m.a, s.title FROM items m JOIN shop.items s ON s.code = 7')).toEqual([{ a: 'main', title: 'shop' }]);
   });

   it('never shows it to the AI agents', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      expect(await clientStructureReader(db as never).listSchemas()).toEqual(['main']);
   });

   it('refuses what is not another SQLite database, without creating files', async () => {
      const missing = path.join(dir, 'missing.db');
      const text = path.join(dir, 'notes.txt');
      fs.writeFileSync(text, 'not a database, only a text long enough to be read as a header of one'.repeat(20));

      await expect(db.attachDatabase({ name: 'missing', file: missing })).rejects.toThrow('does not exist');
      expect(fs.existsSync(missing)).toBe(false);
      await expect(db.attachDatabase({ name: 'notes', file: text })).rejects.toThrow('not a database');
      await expect(db.attachDatabase({ name: 'Main', file: shop })).rejects.toThrow('already the name');
      await expect(db.attachDatabase({ name: 'again', file: path.join(dir, 'main.db') })).rejects.toThrow('already open');
      expect(await attached()).toEqual([]);

      await db.attachDatabase({ name: 'shop', file: shop });
      await expect(db.attachDatabase({ name: 'shop2', file: shop })).rejects.toThrow('already open');
      expect(await attached()).toEqual(['shop']);
   });

   it('is in the tabs with manual commit, opened before and after', async () => {
      await rows('SELECT * FROM items', tab);
      await db.attachDatabase({ name: 'shop', file: shop });
      expect(await rows('SELECT title FROM shop.items WHERE code = 7', tab)).toEqual([{ title: 'shop' }]);
      expect(await rows('SELECT title FROM shop.items WHERE code = 7', { ...tab, tabUid: 'T2' })).toEqual([{ title: 'shop' }]);
   });

   it('is not detached while a tab has changes to commit', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await rows('SELECT 1', { ...tab, tabUid: 'T2' });
      await db.raw('UPDATE shop.items SET title = \'new\' WHERE code = 7', tab);

      await expect(db.detachDatabase({ name: 'shop' })).rejects.toThrow('commit or roll back');
      expect(await attached()).toEqual(['shop']);
      expect(await rows('SELECT COUNT(*) AS n FROM shop.items', { ...tab, tabUid: 'T2' })).toEqual([{ n: 2 }]);

      await db.rollbackTab('T2'); // It read the table: SQLite would wait for it
      await db.commitTab('T1');
      expect(await rows('SELECT title FROM shop.items WHERE code = 7')).toEqual([{ title: 'new' }]);
      await db.detachDatabase({ name: 'shop' });
      expect(await attached()).toEqual([]);
   });

   it('is read by the exports of all the rows, also when attached by a statement', async () => {
      await db.raw(`ATTACH '${shop.replaceAll('\'', '\'\'')}' AS "my shop"`, { split: false });
      const titles: unknown[] = [];
      for await (const batch of db.streamRows({ query: 'SELECT title FROM "my shop".items ORDER BY code' })) titles.push(...batch.rows.flat());
      expect(titles).toEqual(['shop', 'other']);
   });

   it('creates, duplicates and deletes elements there', async () => {
      await db.attachDatabase({ name: 'shop', file: shop });
      await db.createView({ schema: 'shop', name: 'titles', sql: 'SELECT title FROM items' } as never);
      expect(await rows('SELECT * FROM shop.titles')).toHaveLength(2);
      await db.duplicateTable({ schema: 'shop', table: 'items' });
      await db.truncateTable({ schema: 'shop', table: 'items_copy' });
      expect(await rows('SELECT * FROM shop.items_copy')).toEqual([]);
      await db.dropTable({ schema: 'shop', table: 'items_copy' });
      const trigger = await db.getTriggerInformations({ schema: 'shop', trigger: 'items_log' });
      await db.alterTrigger({ trigger: { ...trigger, schema: 'shop', name: 'items_log2', oldName: 'items_log' } } as never);
      expect((await rows('SELECT name FROM main.sqlite_master')).map((row: any) => row.name)).toEqual(['items']);
      expect((await rows('SELECT name FROM shop.sqlite_master WHERE type <> \'table\' ORDER BY name')).map((row: any) => row.name)).toEqual(['items_log2', 'items_title', 'titles']);
   });

   it('is read-only when the connection is', async () => {
      db = await connect(true);
      await db.attachDatabase({ name: 'shop', file: shop });
      expect(await rows('SELECT title FROM shop.items WHERE code = 7')).toEqual([{ title: 'shop' }]);
      await expect(db.raw('DELETE FROM shop.items')).rejects.toThrow(/readonly/);
   });

   it('says when there are too many', async () => {
      for (let i = 0; i < 10; i++) await db.attachDatabase({ name: `d${i}`, file: createFile(`d${i}.db`, 'CREATE TABLE t (a)') });
      await expect(db.attachDatabase({ name: 'shop', file: shop })).rejects.toThrow('max 10');
   });
});
