/**
 * A script that fails at one statement: the error tells where it stopped and keeps the results before it
 * (shown by the query tab next to the error).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { scriptContextOf } from '../../src/main/libs/db/core/scriptError';
import { getTestEngines } from './helpers/engines';

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} script errors`, () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;

      beforeAll(async () => {
         client = await engine.connect();
      });

      afterAll(async () => {
         await client?.destroy();
      });

      const select = (value: number) => engine.name === 'firebird'
         ? `SELECT ${value} AS n FROM RDB$DATABASE`
         : `SELECT ${value} AS n`;
      // SQL Server splits scripts on GO lines only
      const script = (statements: string[]) => engine.name === 'mssql'
         ? statements.join('\nGO\n')
         : statements.map(statement => `${statement};`).join('\n');

      it('tells which statement failed, with the results of the ones before it', async () => {
         const failing = 'SELECT * FROM it_missing_table';
         let error: unknown;
         try {
            await client.raw(script([select(1), select(2), failing, select(4)]), { schema: engine.schema, nest: true, details: true });
         }
         catch (err) {
            error = err;
         }

         const context = scriptContextOf(error);
         expect(context).toMatchObject({ statementIndex: 3, statementCount: 4 });
         expect(context.statement).toContain('it_missing_table');
         expect(context.results).toHaveLength(2);
         // The message is the one of the driver, as before
         expect(String(error)).toMatch(/it_missing_table/i);
      });

      it('runs a script again after a failed one', async () => {
         const result = await client.raw(select(5), { schema: engine.schema });
         expect(result.rows).toHaveLength(1);
      });
   });
}
