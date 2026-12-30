/**
 * A script that leaves its transaction open, in a tab with autocommit: the tab keeps it on a connection of its own.
 * On a shared one the changes of the other tabs would end in it, lost at the disconnection.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

for (const engine of getTestEngines().filter(({ name }) => name !== 'firebird')) { // Every statement has a transaction of its own there
   describe.sequential(`${engine.name} transactions of the scripts`, () => {
      const table = engine.name === 'sqlite' ? 'it_script_tx' : `${engine.schema}.it_script_tx`;
      const begin = engine.name === 'mssql' ? 'BEGIN TRANSACTION' : 'BEGIN';
      const insert = (id: number) => `INSERT INTO ${table} VALUES (${id})`;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const run = (tabUid: string, ...statements: string[]) =>
         client.raw(statements.join(engine.name === 'mssql' ? '\nGO\n' : ';\n'), { schema: engine.schema, autocommit: true, tabUid });
      const ids = async (from = client) => (await from.raw(`SELECT id FROM ${table} ORDER BY id`)).rows.map(({ id }: { id: number }) => Number(id));
      /** What is really saved */
      const saved = async () => {
         await client.destroy();
         client = await engine.connect();
         return await ids();
      };

      beforeEach(async () => {
         client = await engine.connect();
         await client.raw(`DROP TABLE IF EXISTS ${table}`);
         await client.raw(`CREATE TABLE ${table} (id INTEGER)`);
      });

      afterEach(async () => {
         await client.raw(`DROP TABLE IF EXISTS ${table}`);
         await client.destroy();
      });

      // SQLite has one writer at a time: there the other tab can write only once the transaction has ended
      it.skipIf(engine.name === 'sqlite')('doesn\'t take in the changes of the other tabs', async () => {
         await run('a', begin, insert(1));
         expect(client.hasOpenTransaction('a')).toBe(true);
         for (const id of [10, 11, 12]) await run('b', insert(id));
         expect(client.hasOpenTransaction('b')).toBe(false);
         expect(await saved()).toEqual([10, 11, 12]);
      });

      it('goes on with the next queries of the tab, until a COMMIT or a ROLLBACK is run', async () => {
         await run('a', begin, insert(1));
         await run('a', insert(2));
         const { rows } = await run('a', `SELECT id FROM ${table} ORDER BY id`);
         expect(rows.map(({ id }: { id: number }) => Number(id))).toEqual([1, 2]);
         await run('a', 'COMMIT');
         expect(client.hasOpenTransaction('a')).toBe(false);

         await run('a', begin, insert(3));
         await run('a', 'ROLLBACK');
         expect(client.hasOpenTransaction('a')).toBe(false);
         await run('a', insert(4));
         expect(await saved()).toEqual([1, 2, 4]);
      });

      it('ends with the buttons of the tab, then autocommit is on again', async () => {
         await run('a', begin, insert(1));
         await client.commitTab('a');
         expect(client.hasOpenTransaction('a')).toBe(false);
         await run('a', begin, insert(2));
         await client.rollbackTab('a');
         expect(client.hasOpenTransaction('a')).toBe(false);
         await run('a', insert(3));
         expect(await saved()).toEqual([1, 3]);
      });

      it('is undone when the tab is closed', async () => {
         await run('a', begin, insert(1));
         await client.destroyConnectionToCommit('a');
         expect(client.hasOpenTransaction('a')).toBe(false);
         expect(await saved()).toEqual([]);
      });

      it('leaves nothing open when the script commits, or fails', async () => {
         await run('a', begin, insert(1), 'COMMIT');
         expect(client.hasOpenTransaction('a')).toBe(false);
         await expect(run('a', begin, insert(2), 'SELECT * FROM it_missing_table')).rejects.toThrow();
         expect(client.hasOpenTransaction('a')).toBe(false);
         await run('b', insert(3));
         expect(await saved()).toEqual([1, 3]);
      });

      it('stays open after a query that fails later, in manual commit too', async () => {
         await run('a', begin, insert(1));
         await expect(client.raw('SELECT * FROM it_missing_table', { schema: engine.schema, autocommit: false, tabUid: 'a' })).rejects.toThrow();
         expect(client.hasOpenTransaction('a')).toBe(true);
         await client.rollbackTab('a');
         expect(await saved()).toEqual([]);
      });
   });
}
