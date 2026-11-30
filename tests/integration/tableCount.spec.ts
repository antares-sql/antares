/**
 * Total rows shown under the table data (#802): the rows matching the filters are counted, up to a limit
 * that bounds the query on huge tables; without filters the engine estimate of the table is used.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_table_count';
const ROWS = 30;

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} table count`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const count = (params: { where?: string[]; limit?: number }) =>
         ipc.invoke('get-table-count', { uid, schema, table: TABLE, ...params });

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc);
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${table()} (${q('n')} INTEGER NOT NULL)`);
         for (let n = 1; n <= ROWS; n++)
            await client.raw(`INSERT INTO ${table()} (${q('n')}) VALUES (${n})`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('counts the rows matching the filters', async () => {
         expect(await count({ where: [`${q('n')} > 10`], limit: 1000 })).toEqual({ status: 'success', response: 20 });
         expect(await count({ where: [`${q('n')} > 10`, `${q('n')} <= 15`], limit: 1000 })).toEqual({ status: 'success', response: 5 });
         expect(await count({ where: [`${q('n')} > 100`], limit: 1000 })).toEqual({ status: 'success', response: 0 });
      });

      it('stops counting the matching rows after the limit', async () => {
         expect(await count({ where: [`${q('n')} > 10`], limit: 5 })).toEqual({ status: 'success', response: 6 });
      });

      it('without filters returns the rows of the table (an estimate where the engine has one)', async () => {
         const { status, response } = await count({ where: [], limit: 5 }) as { status: string; response: number };
         expect(status).toBe('success');
         expect(response).toBeGreaterThanOrEqual(0);
      });

      if (engine.name === 'pg') {
         const OTHER_SCHEMA = 'it_table_count_other';

         afterAll(async () => {
            await client?.raw(`DROP SCHEMA IF EXISTS ${q(OTHER_SCHEMA)} CASCADE`).catch((): null => null);
         });

         it('reads the estimate of the table in its schema, never a negative one', async () => {
            await client.raw(`DROP SCHEMA IF EXISTS ${q(OTHER_SCHEMA)} CASCADE`);
            await client.raw(`CREATE SCHEMA ${q(OTHER_SCHEMA)}`);
            await client.raw(`CREATE TABLE ${q(OTHER_SCHEMA)}.${q(TABLE)} AS SELECT generate_series(1, 500) AS ${q('n')}`);
            await client.raw(`ANALYZE ${q(OTHER_SCHEMA)}.${q(TABLE)}`);

            // Never analyzed: reltuples is -1 on PostgreSQL 14+, 0 before
            await client.raw(`CREATE TABLE ${q(schema)}.${q('it_table_count_new')} (${q('n')} INTEGER)`);
            try {
               expect(await ipc.invoke('get-table-count', { uid, schema, table: 'it_table_count_new' })).toEqual({ status: 'success', response: 0 });
            }
            finally {
               await client.raw(`DROP TABLE ${q(schema)}.${q('it_table_count_new')}`);
            }

            await client.raw(`ANALYZE ${table()}`);
            expect(await count({})).toEqual({ status: 'success', response: ROWS });
         });
      }
   });
}
