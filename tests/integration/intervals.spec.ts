/** Intervals through the real IPC handlers: rows found by them without a key, and written as SQL INSERT */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_intervals';
const INTERVALS = ['1 year 2 months -3 days', '26 hours 3 minutes 4.000005 seconds', '-1 month'];

const asRendererSendsIt = <T>(value: T): T => JSON.parse(JSON.stringify(value));

for (const engine of getTestEngines().filter(e => ['pg', 'duckdb'].includes(e.name))) {
   describe.sequential(`${engine.name} intervals`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const table = () => `${client.dialect.quoteIdentifier(schema)}.${client.dialect.quoteIdentifier(TABLE)}`;
      const params = { uid, schema, table: TABLE };

      const readRows = async (): Promise<{ iv: unknown; note: string }[]> => (await client.raw(`SELECT * FROM ${table()} ORDER BY note`, { schema })).rows;
      /** What the server has, not what the driver makes of it */
      const stored = async () => (await client.raw(`SELECT CAST(iv AS VARCHAR(100)) || ' ' || note AS stored FROM ${table()} ORDER BY note`)).rows.map((row: { stored: string }) => row.stored);

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
         await client.raw(`DROP TABLE IF EXISTS ${table()}`);
         await client.raw(`CREATE TABLE ${table()} (iv INTERVAL, note VARCHAR(10))`);
      });

      beforeEach(async () => {
         await client.raw(`DELETE FROM ${table()}`);
         await client.raw(`INSERT INTO ${table()} VALUES ${INTERVALS.map((interval, i) => `('${interval}', 'n${i}')`).join(', ')}`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('find the row to change or delete in a table without a key', async () => {
         const [first, second] = asRendererSendsIt(await readRows());
         expect(await ipc.invoke('update-table-rows', { ...params, rows: [{ id: null, orgRow: first, cells: [{ field: 'note', type: 'VARCHAR', content: 'changed' }] }] }))
            .toMatchObject({ status: 'success' });
         expect(await ipc.invoke('delete-table-rows', { ...params, rows: [second] })).toMatchObject({ status: 'success' });
         expect((await readRows()).map(row => row.note)).toEqual(['changed', 'n2']);
      });

      it('are the same when the exported rows are inserted again', async () => {
         const before = await stored();
         const file = path.join(os.tmpdir(), `antares-it-intervals-${engine.name}-${process.pid}.sql`);
         try {
            expect(await ipc.invoke('export-rows', {
               ...params, file, overwrite: true, tabUid: 'it-intervals', taskId: 'intervals', format: 'sql', source: { type: 'table', schema, table: TABLE }
            })).toEqual({ status: 'success', response: INTERVALS.length });

            await client.raw(`DELETE FROM ${table()}`);
            await client.raw(fs.readFileSync(file, 'utf8'), { schema });
            expect(await stored()).toEqual(before);
         }
         finally {
            fs.rmSync(file, { force: true });
         }
      });
   });
}
