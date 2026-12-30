/** Rows with arrays and JSON in a table without a key: found by their values, and only the right one */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_array "rows"';

/** Type of the column, value of the row to find and a value close to it, of the row that must stay */
const cases: [string, string, string][] = [
   ['text[]', 'ARRAY[\'a\', \'\', NULL, \'NULL\', \'it\'\'s\', \'say "hi"\', \'C:\\temp\', E\'x\\ny\', \'[x]\', \'a,b\']', 'ARRAY[\'a\']'],
   ['text[]', '\'{}\'', '\'{""}\''],
   ['int[]', '\'{{1,2},{3,NULL}}\'', '\'{1,2,3,NULL}\''],
   ['numeric[]', '\'{1.50,12345678901234567890.123}\'', '\'{1.5,12345678901234567890.123}\''],
   ['float8[]', '\'{0.1,1e30,0.00001}\'', '\'{0.1,1e30,0.00002}\''],
   ['real[]', '\'{0.1,1e20}\'', '\'{0.2,1e20}\''],
   ['bool[]', '\'{t,f}\'', '\'{t,t}\''],
   ['date[]', '\'{2024-01-02,infinity}\'', '\'{2024-01-02}\''],
   ['timestamptz[]', '\'{2024-07-02 03:04:05.123456+00}\'', '\'{2024-07-02 03:04:05.123457+00}\''],
   ['interval[]', '\'{1 mon}\'', '\'{30 days}\''],
   ['uuid[]', '\'{a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11}\'', '\'{}\''],
   ['bytea[]', 'ARRAY[\'\\x01ff\'::bytea]', 'ARRAY[\'\\x01fe\'::bytea]'],
   ['jsonb[]', 'ARRAY[\'{"a": [1, "it\'\'s"]}\'::jsonb]', 'ARRAY[\'{"a": [1]}\'::jsonb]'],
   ['jsonb', '\'[1, "it\'\'s", {"b": 1, "a": [2]}]\'', '\'[1]\''],
   ['jsonb', '\'[]\'', '\'{}\''],
   ['jsonb', '\'{"bb": 1, "a": [1, 2]}\'', '\'{"bb": 1, "a": [1]}\''],
   ['json', '\'[1,2]\'', '\'[1,3]\''],
   ['jsonb', '\'[1.50, {"price": 2.0}]\'', '\'[1.51, {"price": 2.0}]\''],
   ['json', '\'[ 1.50,  "a" ]\'', '\'[ 1.5,  "b" ]\''],
   ['jsonb[]', 'ARRAY[\'{"price": 1.50}\'::jsonb]', 'ARRAY[\'{"price": 1.51}\'::jsonb]'],
   ['json', '\'{"a": 1}\'', '\'{"a": 2}\'']
];

for (const engine of getTestEngines().filter(e => e.name === 'pg')) {
   describe.sequential('pg rows without a key', () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const params = { uid, schema, table: TABLE };
      const table = `"${schema}"."it_array ""rows"""`;
      const notes = async () => (await client.raw(`SELECT note FROM ${table} ORDER BY note`)).rows.map((row: { note: string }) => row.note);

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
      });
      beforeEach(async () => {
         await client.raw(`DROP TABLE IF EXISTS ${table}`);
      });
      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE IF EXISTS ${table}`).catch((): null => null);
            await client.destroy();
         }
      });

      it.each(cases)('%s %s', async (type, value, other) => {
         await client.raw(`CREATE TABLE ${table} ("the ""value" ${type}, note TEXT)`);
         await client.raw(`INSERT INTO ${table} VALUES (${value}, 'found'), (${other}, 'other')`);
         // As the window sends it
         const read = async (note: string) => JSON.parse(JSON.stringify((await client.raw(`SELECT * FROM ${table} WHERE note = '${note}'`)).rows[0]));

         expect(await ipc.invoke('update-table-rows', { ...params, rows: [{ orgRow: await read('found'), cells: [{ field: 'note', type: 'TEXT', content: 'saved' }] }] }))
            .toMatchObject({ status: 'success' });
         expect(await notes()).toEqual(['other', 'saved']);

         expect(await ipc.invoke('update-table-rows', { ...params, rows: [{ orgRow: await read('saved'), cells: [{ field: 'note', type: 'TEXT', content: 'changed' }] }] }))
            .toMatchObject({ status: 'success' });
         expect(await notes()).toEqual(['changed', 'other']);

         expect(await ipc.invoke('delete-table-rows', { ...params, rows: [await read('changed')] })).toMatchObject({ status: 'success' });
         expect(await notes()).toEqual(['other']);
      });
   });
}
