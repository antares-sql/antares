/** Arrays exported as SQL INSERT, from the grid and with all the rows of the table, are the same once inserted again */
import { formatRows } from 'common/libs/exportRows';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_arrays';
const columns: Record<string, string> = {
   'text[]': 'ARRAY[\'a\', \'\', NULL, \'NULL\', \'it\'\'s\', \'say "hi"\', \'C:\\temp\', E\'x\\ny\', \'[x]\', \'{y}\', \'a,b\']',
   'int[]': '\'{{1,2},{3,NULL}}\'',
   'varchar(5)[]': '\'{}\'',
   'numeric[]': '\'{1.50,12345678901234567890.123,NaN}\'',
   'float8[]': '\'{0.1,NaN,-Infinity}\'',
   'bool[]': '\'{t,f}\'',
   'date[]': '\'{2024-01-02,infinity}\'',
   'timestamp[]': '\'{2024-01-02 03:04:05.123456}\'',
   'timestamptz[]': '\'{2024-07-02 03:04:05.123456+00}\'',
   'uuid[]': '\'{a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11}\'',
   'bytea[]': 'ARRAY[\'\\x01ff\'::bytea]',
   'jsonb[]': 'ARRAY[\'{"a": [1, "it\'\'s"]}\'::jsonb]'
};

for (const engine of getTestEngines().filter(e => e.name === 'pg')) {
   describe.sequential('pg arrays', () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const table = `"${schema}"."${TABLE}"`;
      const names = Object.keys(columns).map((_, i) => `c${i}`);

      const stored = async () => (await client.raw(`SELECT ${names.map(name => `${name}::text`).join(', ')} FROM ${table}`)).rows;
      const insertAgain = async (sql: string) => {
         await client.raw(`DELETE FROM ${table}`);
         await client.raw(sql, { schema });
         return await stored();
      };
      let before: object[];

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
         await client.raw(`DROP TABLE IF EXISTS ${table}`);
         await client.raw(`CREATE TABLE ${table} (${Object.keys(columns).map((type, i) => `${names[i]} ${type}`).join(', ')})`);
      });

      beforeEach(async () => {
         await client.raw(`DELETE FROM ${table}`);
         await client.raw(`INSERT INTO ${table} VALUES (${Object.values(columns).join(', ')})`);
         before = await stored();
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('from the grid', async () => {
         const { rows, fields } = await client.raw(`SELECT * FROM ${table}`, { schema, details: true });
         const info = Object.fromEntries(fields.map((field: { name: string }) => [field.name, field]));
         expect(await insertAgain(formatRows({ type: 'sql', content: structuredClone(rows), table: TABLE, client: 'pg', fields: info }))).toEqual(before);
      });

      it('with all the rows of the table', async () => {
         const file = path.join(os.tmpdir(), `antares-it-arrays-${process.pid}.sql`);
         try {
            expect(await ipc.invoke('export-rows', {
               uid, file, overwrite: true, schema, table: TABLE, tabUid: 'it-arrays', taskId: 'arrays', format: 'sql', source: { type: 'table', schema, table: TABLE }
            })).toEqual({ status: 'success', response: 1 });
            expect(await insertAgain(fs.readFileSync(file, 'utf8'))).toEqual(before);
         }
         finally {
            fs.rmSync(file, { force: true });
         }
      });
   });
}
