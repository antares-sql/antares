/**
 * Rows of the query tabs limited by `maxRows` (#771): a SELECT of a huge table loaded every row
 * and crashed the app. The rows beyond the limit are not kept and the result is marked as truncated.
 */
import { ClientCode } from 'common/interfaces/antares';
import { sortedQuery } from 'common/libs/sortedQuery';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_row_limit';
const ROWS = 25;

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} query row limit`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      /** Runs SQL like a query tab does */
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const run = async (sql: string, maxRows?: number): Promise<any[]> => {
         const result = await client.raw(sql, { nest: true, details: true, comments: false, schema, maxRows });
         return Array.isArray(result) ? result : [result];
      };
      const values = (rows: Record<string, unknown>[]) => rows.map(row => Number(Object.values(row)[0]));

      beforeAll(async () => {
         client = await engine.connect();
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

      it('keeps the first rows and marks the result as truncated', async () => {
         const [result] = await run(`SELECT ${q('n')} FROM ${table()} ORDER BY ${q('n')}`, 10);

         expect(values(result.rows)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
         expect(result.truncated).toBe(true);
         expect(result.fields.map((field: { name: string }) => field.name.toLowerCase())).toEqual(['n']);
      });

      it('doesn\'t mark a result within the limit', async () => {
         const [exact] = await run(`SELECT ${q('n')} FROM ${table()} ORDER BY ${q('n')}`, ROWS);
         expect(exact.rows).toHaveLength(ROWS);
         expect(exact.truncated).toBeFalsy();

         const [unlimited] = await run(`SELECT ${q('n')} FROM ${table()}`);
         expect(unlimited.rows).toHaveLength(ROWS);
         expect(unlimited.truncated).toBeFalsy();
      });

      it('runs the next statements after a truncated result, on the same connection', async () => {
         const results = await run(`SELECT ${q('n')} FROM ${table()} ORDER BY ${q('n')}; UPDATE ${table()} SET ${q('n')} = ${q('n')} WHERE ${q('n')} = 1; SELECT COUNT(*) AS ${q('c')} FROM ${table()}`, 5);
         const sets = results.filter(result => result.rows?.length);

         expect(values(sets[0].rows)).toEqual([1, 2, 3, 4, 5]);
         expect(sets[0].truncated).toBe(true);
         expect(values(sets[sets.length - 1].rows)).toEqual([ROWS]);

         // The connection is still usable
         const [after] = await run(`SELECT ${q('n')} FROM ${table()} WHERE ${q('n')} = 3`, 5);
         expect(values(after.rows)).toEqual([3]);
      });

      // A truncated result is sorted by running the query again (sortedQuery)
      it('runs the query sorted by a column of its result', async () => {
         const sorted = async (sql: string) => values((await run(sortedQuery(sql, engine.name as ClientCode, 1, 'desc'), 3))[0].rows);
         const firstFive = {
            mssql: `SELECT TOP 5 ${q('n')} FROM ${table()} ORDER BY ${q('n')}`,
            firebird: `SELECT FIRST 5 ${q('n')} FROM ${table()} ORDER BY ${q('n')}`
         }[engine.name as string] ?? `SELECT ${q('n')} FROM ${table()} ORDER BY ${q('n')} LIMIT 5`;

         expect(await sorted(`SELECT ${q('n')} FROM ${table()}`)).toEqual([25, 24, 23]);
         expect(await sorted(`SELECT ${q('n')} FROM ${table()} ORDER BY ${q('n')} ASC`)).toEqual([25, 24, 23]);
         // The same five rows, in the other order
         expect(await sorted(firstFive)).toEqual([5, 4, 3]);
      });

      if (engine.name === 'firebird') {
         // Binary BLOBs are read after the fetch, through functions of the rows: also when the rows are streamed
         it('reads binary BLOBs of the kept rows', async () => {
            await client.raw(`DROP TABLE ${q('IT_ROW_LIMIT_BLOB')}`).catch((): null => null);
            await client.raw(`CREATE TABLE ${q('IT_ROW_LIMIT_BLOB')} (${q('N')} INTEGER, ${q('B')} BLOB SUB_TYPE 0)`);
            try {
               for (let n = 1; n <= 3; n++)
                  await client.raw(`INSERT INTO ${q('IT_ROW_LIMIT_BLOB')} VALUES (${n}, x'0${n}FF')`);

               const [result] = await run(`SELECT ${q('N')}, ${q('B')} FROM ${q('IT_ROW_LIMIT_BLOB')} ORDER BY ${q('N')}`, 2);
               expect(result.truncated).toBe(true);
               expect(result.rows.map((row: Record<string, Buffer>) => Buffer.from(Object.values(row)[1]).toString('hex'))).toEqual(['01ff', '02ff']);
            }
            finally {
               await client.raw(`DROP TABLE ${q('IT_ROW_LIMIT_BLOB')}`).catch((): null => null);
            }
         });
      }

      if (engine.name === 'mysql' || engine.name === 'maria') {
         // #1040: every result set of a procedure, each one limited
         it('limits each result set of a procedure', async () => {
            await client.raw(`DROP PROCEDURE IF EXISTS ${q(schema)}.${q('it_row_limit_sets')}`);
            await client.raw(`CREATE PROCEDURE ${q(schema)}.${q('it_row_limit_sets')}() BEGIN SELECT ${q('n')} FROM ${table()} ORDER BY ${q('n')}; SELECT ${q('n')} FROM ${table()} WHERE ${q('n')} <= 2 ORDER BY ${q('n')}; END`, { split: false });
            try {
               const sets = (await run(`CALL ${q(schema)}.${q('it_row_limit_sets')}()`, 3)).filter(result => result.rows?.length);

               expect(sets.map(set => values(set.rows))).toEqual([[1, 2, 3], [1, 2]]);
               expect(sets.map(set => !!set.truncated)).toEqual([true, false]);
            }
            finally {
               await client.raw(`DROP PROCEDURE IF EXISTS ${q(schema)}.${q('it_row_limit_sets')}`);
            }
         });
      }
   });
}
