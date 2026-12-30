import { describe, expect, it, vi } from 'vitest';

import { deleteRows, previewRowUpdates, updateRows } from '../../../src/main/libs/rowChanges';
import { offlineClient } from '../../helpers/offlineClient';
import { captureRaw, normalizeSql } from '../helpers/captureSql';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));

const target = { uid: 'x', schema: 'main', table: 't' };
const cell = (field: string, content: unknown, type = 'VARCHAR') => ({ field, type, content });
const options = { tabUid: 'T1', readFile: vi.fn() };

/** `found`: rows counted by the checks; `equal`: rows read to compare them */
function setup (found = 1, equal: Record<string, unknown>[] = []) {
   const client = offlineClient('sqlite');
   const capture = captureRaw(client as never, sql => sql.includes('COUNT(*)') ? [{ matching_rows: found }] : sql.includes('SELECT') ? equal : []);
   vi.spyOn(client, 'getTableColumns').mockResolvedValue([{ name: 'a' }, { name: 'b' }] as never);
   const calls: string[] = [];
   for (const method of ['commitTab', 'rollbackTab', 'destroyConnectionToCommit'] as const) {
      vi.spyOn(client, method).mockImplementation(async () => {
         calls.push(method);
      });
   }
   return { client, capture, calls, changes: () => capture.sql.filter(sql => !sql.startsWith('SELECT')) };
}

describe('changes of the rows of the grid', () => {
   it('saves the changed cells of a row with one UPDATE, all the rows in one transaction', async () => {
      const { client, capture, calls } = setup();
      // What the table has: before the commit the old values, then the new ones
      vi.spyOn(client, 'raw').mockImplementation((async (sql: string, args: { tabUid?: string }) => {
         capture.queries.push({ sql: normalizeSql(sql), args });
         if (sql.includes('COUNT(*)')) return { rows: [{ matching_rows: 1 }] };
         const isFirst = sql.includes('it\'\'s') || sql.includes('5');
         return { rows: [args.tabUid ? isFirst ? { id: 'it\'s', name: 'old' } : { name: 'x' } : isFirst ? { id: 5, name: 'O\'Reilly' } : { name: null }] };
      }) as never);
      const result = await updateRows(client, {
         ...target,
         primary: 'id',
         rows: [
            { orgRow: { id: 'it\'s', name: 'old' }, cells: [cell('id', 5, 'INTEGER'), cell('name', 'O\'Reilly')] },
            { orgRow: { id: 2 }, cells: [cell('name', null)] }
         ]
      }, options);

      expect(result).toEqual({ reload: false });
      expect(capture.sql).toEqual([
         'SELECT COUNT(*) AS matching_rows FROM "main"."t" WHERE "id" = \'it\'\'s\'',
         'SELECT "id", "name" FROM "main"."t" WHERE "id" = \'it\'\'s\'',
         'UPDATE "main"."t" SET "id" = 5, "name" = \'O\'\'Reilly\' WHERE "id" = \'it\'\'s\' LIMIT 1',
         'SELECT COUNT(*) AS matching_rows FROM "main"."t" WHERE "id" = 2',
         'SELECT "name" FROM "main"."t" WHERE "id" = 2',
         'UPDATE "main"."t" SET "name" = NULL WHERE "id" = 2 LIMIT 1',
         'SELECT "id", "name" FROM "main"."t" WHERE "id" = 5',
         'SELECT "name" FROM "main"."t" WHERE "id" = 2'
      ]);
      expect(capture.queries.slice(0, 6).every(({ args }) => args.tabUid === 'T1' && args.autocommit === false)).toBe(true);
      expect(calls).toEqual(['commitTab', 'destroyConnectionToCommit']);
   });

   // #1004: with a composite primary key the renderer sends no primary
   it('finds a row without a single-column key, or with NULL in it, by its original values, and reloads', async () => {
      for (const primary of [undefined, 'b']) {
         const { client, changes } = setup();
         const result = await updateRows(client, { ...target, primary, rows: [{ orgRow: { a: 1, b: null }, cells: [cell('b', 'new')] }] }, options);
         expect(result).toEqual({ reload: true });
         expect(changes()).toEqual(['UPDATE "main"."t" SET "b" = \'new\' WHERE "a" = 1 AND "b" IS NULL LIMIT 1']);
      }
   });

   it('undoes everything at the first error', async () => {
      const { client, calls } = setup();
      vi.spyOn(client, 'raw').mockRejectedValue(new Error('constraint'));
      await expect(updateRows(client, { ...target, primary: 'id', rows: [{ orgRow: { id: 1 }, cells: [cell('a', 'x')] }] }, options)).rejects.toThrow('constraint');
      expect(calls).toEqual(['rollbackTab', 'destroyConnectionToCommit']);
   });

   it('refuses to change a row that is not there anymore, or that can be another one', async () => {
      const update = { ...target, rows: [{ orgRow: { a: 'x' }, cells: [cell('a', 'y')] }] };
      // Equal for the collation of the column, not the same
      for (const [found, equal, error] of [[0, [], /not in the table anymore/], [2, [{ a: 'x', b: 1 }, { a: 'X', b: 1 }], /2 rows of the table/]] as const) {
         const { client, calls, changes } = setup(found, [...equal]);
         await expect(updateRows(client, update, options)).rejects.toThrow(error);
         await expect(deleteRows(client, { ...target, rows: [{ a: 'x' }] }, options)).rejects.toThrow(error);
         expect(changes()).toEqual([]);
         expect(calls).toEqual(['rollbackTab', 'destroyConnectionToCommit', 'rollbackTab', 'destroyConnectionToCommit']);
      }
   });

   it('changes one of the rows equal in every column', async () => {
      const { client, changes } = setup(2, [{ a: 'x', b: NaN }, { a: 'x', b: NaN }]);
      await updateRows(client, { ...target, rows: [{ orgRow: { a: 'x' }, cells: [cell('a', 'y')] }] }, options);
      expect(changes()).toEqual(['UPDATE "main"."t" SET "a" = \'y\' WHERE "a" = \'x\' LIMIT 1']);
   });

   it('deletes the rows by key and by values in one transaction', async () => {
      const { client, changes, calls } = setup(2);
      await deleteRows(client, { ...target, primary: 'id', rows: [{ id: 1, a: 1 }, { id: null, a: 2 }, { id: 3, a: 1 }, { id: null, a: 2 }] }, options);
      expect(changes()).toEqual([
         'DELETE FROM "main"."t" WHERE "id" IN (1,3) LIMIT 2',
         'DELETE FROM "main"."t" WHERE "id" IS NULL AND "a" = 2 LIMIT 1',
         'DELETE FROM "main"."t" WHERE "id" IS NULL AND "a" = 2 LIMIT 1'
      ]);
      expect(calls).toEqual(['commitTab', 'destroyConnectionToCommit']);
   });

   it('previews the statements without running them or reading the files', async () => {
      const { client, capture } = setup();
      expect(await previewRowUpdates(client, {
         ...target, primary: 'id', rows: [{ orgRow: { id: 1 }, cells: [cell('photo', 'C:\\pics\\a.png', 'BLOB'), cell('a', 'x')] }]
      })).toEqual(['UPDATE "main"."t" SET "photo" = /* C:\\pics\\a.png */, "a" = \'x\' WHERE "id" = 1 LIMIT 1;']);
      expect(capture.sql).toEqual([]);
   });
});
