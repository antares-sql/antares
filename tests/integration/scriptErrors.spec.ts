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

      if (['pg', 'mssql'].includes(engine.name)) {
         it('undoes the transaction of the script, and the connection can still be used', async () => {
            const [begin, id] = engine.name === 'pg' ? ['BEGIN', 'txid_current()'] : ['SET XACT_ABORT ON; BEGIN TRANSACTION', '@@TRANCOUNT'];
            const pooled = await engine.connect({ poolSize: 3 });
            try {
               const table = `${engine.schema}.it_rolled_back`;
               for (let i = 0; i < 4; i++)
                  await expect(pooled.raw(script([begin, `CREATE TABLE ${table} (id int)`, 'SELECT * FROM it_missing_table']), { autocommit: true, tabUid: 'x' })).rejects.toThrow('it_missing_table');
               for (let i = 0; i < 4; i++) await pooled.raw(`SELECT ${id} AS n`);
               await expect(pooled.raw(`SELECT * FROM ${table}`)).rejects.toThrow('it_rolled_back');
               await pooled.raw(script([begin, `CREATE TABLE ${table} (id int)`, engine.name === 'pg' ? 'COMMIT' : 'COMMIT TRANSACTION']), { autocommit: true, tabUid: 'x' });
               await pooled.raw(`DROP TABLE ${table}`);
            }
            finally {
               await pooled.destroy();
            }
         });
      }

      if (['sqlite', 'duckdb'].includes(engine.name)) {
         it('undoes only the transaction that the script started, and gives the connection its settings back', async () => {
            const run = (...statements: string[]) => client.raw(script(statements), { schema: engine.schema, autocommit: true, tabUid: 'x' });
            const begin = engine.name === 'sqlite' ? ['PRAGMA foreign_keys = OFF', 'BEGIN IMMEDIATE', 'PRAGMA legacy_alter_table = ON'] : ['BEGIN TRANSACTION'];
            for (let i = 0; i < 2; i++) {
               await expect(run(...begin, 'CREATE TABLE it_rolled_back (id int)', 'SELECT * FROM it_missing_table')).rejects.toThrow('it_missing_table');
               await run('SELECT 1 AS n');
               await expect(run('SELECT * FROM it_rolled_back')).rejects.toThrow('it_rolled_back');
            }
            if (engine.name === 'sqlite') {
               expect((await run('PRAGMA foreign_keys')).rows).toEqual([{ foreign_keys: 1 }]);
               expect((await run('PRAGMA legacy_alter_table')).rows).toEqual([{ legacy_alter_table: 0 }]);
               // The user's one, started before
               await run('BEGIN');
               await run('CREATE TABLE it_rolled_back (id int)');
               await expect(run('SELECT 1 AS n', 'SELECT * FROM it_missing_table')).rejects.toThrow('it_missing_table');
               expect((await run('SELECT * FROM it_rolled_back')).rows).toEqual([]);
               await run('ROLLBACK');
            }
         });
      }

      if (engine.name === 'firebird') {
         it('undoes a change of the structure that fails only at its commit, or nobody could change the table anymore', async () => {
            const other = await engine.connect();
            try {
               await client.raw('RECREATE TABLE IT_UNDONE (ID INTEGER)');
               await client.raw('INSERT INTO IT_UNDONE VALUES (NULL)');
               await expect(client.raw('ALTER TABLE IT_UNDONE ALTER ID SET NOT NULL')).rejects.toThrow();
               await other.raw('ALTER TABLE IT_UNDONE ADD X INTEGER');
               await other.raw('DROP TABLE IT_UNDONE');
            }
            finally {
               await other.destroy();
            }
         });
      }

      const failure = async (sql: string) => {
         try {
            await client.raw(sql, { schema: engine.schema });
         }
         catch (err) {
            return scriptContextOf(err);
         }
         throw new Error('the statement did not fail');
      };
      const marked = (context: ReturnType<typeof scriptContextOf>) =>
         context.errorRange ? context.statement.slice(context.errorRange.from, context.errorRange.to) : null;

      it('tells where in the statement a missing column is', async () => {
         const from = engine.name === 'firebird' ? '\nFROM RDB$DATABASE' : '';
         const context = await failure(script([select(1), `SELECT\n  1 AS a,\n  nope_col${from}`]));
         expect(context.statementIndex).toBe(2);
         expect(marked(context)).toBe('nope_col');
      });

      it('tells where in the statement a syntax error is', async () => {
         const context = await failure('SELECT 1 AS a\nFROMM it_missing_table');
         // Engines stop at different tokens: the mark is on the second line
         const { from } = context.errorRange;
         expect(from).toBeGreaterThanOrEqual(context.statement.indexOf('\n'));
         expect(marked(context)).toMatch(/^(FROMM|it_missing_table)$/);
      });

      it('runs a script again after a failed one', async () => {
         const result = await client.raw(select(5), { schema: engine.schema });
         expect(result.rows).toHaveLength(1);
      });
   });
}
