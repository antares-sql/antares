import { describe, expect, it, vi } from 'vitest';

import { previewRowUpdates, updateTableRows } from '../../../src/main/libs/rowEdits';
import { offlineClient } from '../../helpers/offlineClient';
import { captureRaw } from '../helpers/captureSql';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));

const target = { uid: 'x', schema: 'main', table: 't' };
const cell = (field: string, content: unknown, type = 'VARCHAR') => ({ field, type, content });

function setup () {
   const client = offlineClient('sqlite');
   const capture = captureRaw(client as never);
   const calls: string[] = [];
   for (const method of ['commitTab', 'rollbackTab', 'destroyConnectionToCommit'] as const) {
      vi.spyOn(client, method).mockImplementation(async () => {
         calls.push(method);
      });
   }
   return { client, capture, calls };
}

describe('row edits', () => {
   it('saves the changed cells of a row with one UPDATE, all the rows in one transaction', async () => {
      const { client, capture, calls } = setup();
      const result = await updateTableRows(client, {
         ...target,
         primary: 'id',
         rows: [
            { id: 1, orgRow: { id: 1 }, cells: [cell('id', 5, 'INTEGER'), cell('name', 'O\'Reilly')] },
            { id: 2, orgRow: { id: 2 }, cells: [cell('name', null)] }
         ]
      }, { tabUid: 'T1', readFile: vi.fn() });

      expect(result).toEqual({ reload: false });
      expect(capture.sql).toEqual([
         'UPDATE "main"."t" SET "id" = 5, "name" = \'O\'\'Reilly\' WHERE "id" = 1 LIMIT 1',
         'UPDATE "main"."t" SET "name" = NULL WHERE "id" = 2 LIMIT 1'
      ]);
      expect(calls).toEqual(['commitTab', 'destroyConnectionToCommit']);
   });

   it('finds a row without a key by its original values, and reloads', async () => {
      const { client, capture } = setup();
      const result = await updateTableRows(client, {
         ...target, rows: [{ id: null, orgRow: { a: 1, b: null, _antares_id: 'x' }, cells: [cell('b', 'new')] }]
      }, { tabUid: 'T1', readFile: vi.fn() });

      expect(result).toEqual({ reload: true });
      expect(capture.sql).toEqual(['UPDATE "main"."t" SET "b" = \'new\' WHERE "a" = 1 AND "b" IS NULL LIMIT 1']);
   });

   it('finds JSON and arrays of PostgreSQL by their value, not by the text of the server', () => {
      const orgRow = { doc: { a: 'it\'s' }, ints: [1, null], texts: ['1.50', null], at: null as string };
      expect(previewRowUpdates(offlineClient('pg'), { ...target, schema: 'public', rows: [{ id: null, orgRow, cells: [cell('note', 'x')] }] })).toEqual([
         'UPDATE "public"."t" SET "note" = \'x\' WHERE to_jsonb("doc") = \'{"a":"it\'\'s"}\'::jsonb AND to_jsonb("ints") = \'[1,null]\'::jsonb ' +
         'AND (to_jsonb("texts") = \'["1.50",null]\'::jsonb OR "texts"::text = \'{"1.50",NULL}\'::text[]::text) AND "at" IS NULL;'
      ]);
   });

   it('undoes everything at the first error', async () => {
      const { client, calls } = setup();
      vi.spyOn(client, 'raw').mockRejectedValue(new Error('constraint'));
      await expect(updateTableRows(client, {
         ...target, primary: 'id', rows: [{ id: 1, orgRow: {}, cells: [cell('a', 'x')] }]
      }, { tabUid: 'T1', readFile: vi.fn() })).rejects.toThrow('constraint');
      expect(calls).toEqual(['rollbackTab', 'destroyConnectionToCommit']);
   });

   it('previews the statements without running them or reading the files', () => {
      const { client, capture } = setup();
      expect(previewRowUpdates(client, {
         ...target, primary: 'id', rows: [{ id: 1, orgRow: {}, cells: [cell('photo', 'C:\\pics\\a.png', 'BLOB'), cell('a', 'x')] }]
      })).toEqual(['UPDATE "main"."t" SET "photo" = /* C:\\pics\\a.png */, "a" = \'x\' WHERE "id" = 1 LIMIT 1;']);
      expect(capture.sql).toEqual([]);
   });
});
