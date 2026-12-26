/**
 * Total rows shown above the table data (#802, #1026): counted up to a limit that bounds the query on huge tables,
 * then the estimate of the engine where there is one. Without a limit (on demand) all the rows are counted.
 */
import { TableCount } from 'common/interfaces/tableApis';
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
      const count = (params: { where?: string[]; limit?: number; tabUid?: string }) =>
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
         expect(await count({ where: [`${q('n')} > 10`], limit: 1000 })).toEqual({ status: 'success', response: { count: 20, type: 'exact' } });
         expect(await count({ where: [`${q('n')} > 10`, `${q('n')} <= 15`], limit: 1000 })).toEqual({ status: 'success', response: { count: 5, type: 'exact' } });
         expect(await count({ where: [`${q('n')} > 100`], limit: 1000 })).toEqual({ status: 'success', response: { count: 0, type: 'exact' } });
      });

      it('stops counting the matching rows after the limit', async () => {
         expect(await count({ where: [`${q('n')} > 10`], limit: 5 })).toEqual({ status: 'success', response: { count: 5, type: 'more' } });
      });

      it('counts all the rows without a limit', async () => {
         expect(await count({ tabUid: 'T1' })).toEqual({ status: 'success', response: { count: ROWS, type: 'exact' } });
         expect(await count({ where: [`${q('n')} > 10`], tabUid: 'T2' })).toEqual({ status: 'success', response: { count: 20, type: 'exact' } });
      });

      it('without filters gives the real rows of a small table', async () => {
         expect(await count({ where: [], limit: 1000 })).toEqual({ status: 'success', response: { count: ROWS, type: 'exact' } });
      });

      if (['mysql', 'maria', 'pg'].includes(engine.name)) {
         const analyze = () => client.raw(`${engine.name === 'pg' ? 'ANALYZE' : 'ANALYZE TABLE'} ${table()}`);

         it('gives the estimate of the engine beyond the limit', async () => {
            await analyze();
            const { response } = await count({ limit: 5 }) as { response: TableCount };
            expect(response.type).toBe('estimate');
            expect(response.count).toBeGreaterThan(5);
         });

         it('does not count a view by itself, only on demand', async () => {
            const view = `${q(schema)}.${q('it_table_count_view')}`;
            await client.raw(`DROP VIEW IF EXISTS ${view}`);
            await client.raw(`CREATE VIEW ${view} AS SELECT * FROM ${table()}`);
            try {
               const params = { uid, schema, table: 'it_table_count_view', isView: true };
               expect(await ipc.invoke('get-table-count', { ...params, limit: 1000 })).toEqual({ status: 'success', response: { count: 0, type: 'estimate' } });
               expect(await ipc.invoke('get-table-count', params)).toEqual({ status: 'success', response: { count: ROWS, type: 'exact' } });
            }
            finally {
               await client.raw(`DROP VIEW ${view}`);
            }
         });

         it('stops the count of all the rows on the server', async () => {
            const slow = engine.name === 'pg' ? 'pg_sleep(1) IS NOT NULL' : 'SLEEP(1) = 0';
            const start = Date.now();
            const counting = count({ where: [slow], tabUid: 'T3' }) as Promise<{ status: string }>;
            await new Promise(resolve => setTimeout(resolve, 500));
            await client.killTabQuery('T3');
            await counting;
            expect(Date.now() - start).toBeLessThan(5000); // One second per row otherwise
         });
      }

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
            await client.raw(`ANALYZE ${table()}`);
            expect(await count({ limit: 5 })).toEqual({ status: 'success', response: { count: ROWS, type: 'estimate' } });

            // Never analyzed: reltuples is -1 on PostgreSQL 14+, 0 before
            await client.raw(`CREATE TABLE ${q(OTHER_SCHEMA)}.${q('it_table_count_new')} AS SELECT generate_series(1, 20) AS ${q('n')}`);
            expect(await ipc.invoke('get-table-count', { uid, schema: OTHER_SCHEMA, table: 'it_table_count_new', limit: 5 })).toEqual({ status: 'success', response: { count: 5, type: 'more' } });
         });
      }
   });
}
