/**
 * EXECUTE PROCEDURE and INSERT ... RETURNING give one row, that the driver returns alone and not in a list: its values
 * were read as rows (the letters of a text as columns), and with the row limit of the query tabs it was lost.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_single_row';
const PROCEDURES = ['it_one', 'it_text', 'it_none', 'it_nulls', 'it_many'];

for (const engine of getTestEngines().filter(e => e.name === 'firebird')) {
   describe.sequential('firebird statements with a single row', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;

      const clean = async () => {
         for (const name of PROCEDURES) await client.raw(`DROP PROCEDURE "${name}"`).catch((): null => null);
         await client.raw(`DROP TABLE "${TABLE}"`).catch((): null => null);
      };

      beforeAll(async () => {
         client = await engine.connect();
         await clean();
         for (const sql of [
            `CREATE TABLE "${TABLE}" (ID INTEGER, NAME VARCHAR(20))`,
            'CREATE PROCEDURE "it_one" (A INTEGER) RETURNS (E INTEGER, R VARCHAR(20), N INTEGER) AS BEGIN R = A || \'x y\'; N = 42; END',
            'CREATE PROCEDURE "it_text" RETURNS (T BLOB SUB_TYPE TEXT, R VARCHAR(5)) AS BEGIN T = \'a long text\'; R = \'r\'; END',
            'CREATE PROCEDURE "it_none" AS BEGIN END',
            'CREATE PROCEDURE "it_nulls" RETURNS (A INTEGER, B VARCHAR(5)) AS BEGIN END',
            'CREATE PROCEDURE "it_many" RETURNS (N INTEGER) AS BEGIN N = 1; SUSPEND; N = 2; SUSPEND; END'
         ]) await client.raw(sql, { split: false });
      });

      afterAll(async () => {
         if (client) {
            await clean();
            await client.destroy();
         }
      });

      // With a limit the driver streams the rows
      for (const maxRows of [undefined, 1000]) {
         const rowsOf = async (sql: string) => (await client.raw(sql, { split: false, maxRows })).rows;

         describe(maxRows ? 'with a limit of rows' : 'without limits', () => {
            it('reads the values returned by a procedure', async () => {
               expect(await rowsOf('EXECUTE PROCEDURE "it_one"(1)')).toEqual([{ E: null, R: '1x y', N: 42 }]);
               expect(await rowsOf('EXECUTE PROCEDURE "it_nulls"')).toEqual([{ A: null, B: null }]);
               expect(await rowsOf('EXECUTE PROCEDURE "it_many"')).toEqual([{ N: 1 }]);
            });

            it('reads a long text', async () => {
               const [row, ...others] = await rowsOf('EXECUTE PROCEDURE "it_text"');
               expect(others).toEqual([]);
               expect({ T: String(row.T), R: row.R }).toEqual({ T: 'a long text', R: 'r' });
            });

            it('reads the row of INSERT ... RETURNING', async () => {
               expect(await rowsOf(`INSERT INTO "${TABLE}" VALUES (7, 'abc') RETURNING NAME, ID`)).toEqual([{ NAME: 'abc', ID: 7 }]);
            });

            it('has no rows for a procedure that returns nothing, and all the ones of a SELECT', async () => {
               expect(await rowsOf('EXECUTE PROCEDURE "it_none"') || []).toEqual([]);
               expect(await rowsOf('SELECT * FROM "it_many"')).toEqual([{ N: 1 }, { N: 2 }]);
               expect(await rowsOf('SELECT * FROM "it_many" WHERE N > 5')).toEqual([]);
            });
         });
      }
   });
}
