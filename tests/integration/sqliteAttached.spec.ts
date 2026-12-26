/** SQLite: tables of an attached database, also with the name of a table of the connected one */
import Database = require('better-sqlite3');
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
});
