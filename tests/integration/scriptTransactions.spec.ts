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
         await expect(run('a', begin, insert(2), 'SELECT * FROM it_missing_table')).rejects.toThrow(/rolled back/);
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

/** Transactions that the text of the script doesn't tell */
const hidden: Record<string, { name: string; start: string; end: string }[]> = {
   mysql: [
      { name: 'a procedure', start: 'CALL it_script_begin()', end: 'COMMIT' },
      { name: 'an executable comment', start: '/*!40000 BEGIN */', end: 'COMMIT' },
      { name: 'XA', start: 'XA START \'it_script\'', end: 'XA END \'it_script\'; XA ROLLBACK \'it_script\'' },
      { name: 'autocommit off', start: 'SET autocommit=0', end: 'COMMIT; SET autocommit=1' }
   ],
   mssql: [
      { name: 'implicit transactions', start: 'SET IMPLICIT_TRANSACTIONS ON', end: 'COMMIT; SET IMPLICIT_TRANSACTIONS OFF' },
      { name: 'the ANSI defaults', start: 'SET ANSI_DEFAULTS ON', end: 'COMMIT; SET IMPLICIT_TRANSACTIONS OFF' }
   ]
};
hidden.maria = hidden.mysql;

for (const engine of getTestEngines().filter(({ name }) => hidden[name])) {
   describe.sequential(`${engine.name} transactions not written in the scripts`, () => {
      const table = `${engine.schema}.it_script_tx`;
      const isMssql = engine.name === 'mssql';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const run = (tabUid: string, ...statements: string[]) =>
         client.raw(statements.join(isMssql ? '\nGO\n' : ';\n'), { schema: engine.schema, autocommit: true, tabUid });
      const insertOthers = async () => {
         for (const id of [10, 11, 12, 13, 14, 15]) await run('b', `INSERT INTO ${table} VALUES (${id})`);
      };
      const saved = async () => {
         await client.destroy();
         client = await engine.connect();
         return (await client.raw(`SELECT id FROM ${table} ORDER BY id`)).rows.map(({ id }: { id: number }) => Number(id));
      };
      const create = (body: string) => client.raw(`CREATE PROCEDURE ${engine.schema}.it_script_begin ${body}`, { schema: engine.schema, split: false });

      beforeEach(async () => {
         client = await engine.connect();
         await client.raw(`DROP TABLE IF EXISTS ${table}`);
         await client.raw(`DROP PROCEDURE IF EXISTS ${engine.schema}.it_script_begin`);
         await client.raw(`CREATE TABLE ${table} (id INTEGER)`);
         await create(isMssql ? 'AS BEGIN TRANSACTION' : '() BEGIN START TRANSACTION; END');
      });

      afterEach(async () => {
         await client.raw(`DROP TABLE IF EXISTS ${table}`);
         await client.raw(`DROP PROCEDURE IF EXISTS ${engine.schema}.it_script_begin`);
         await client.destroy();
      });

      it.each(hidden[engine.name])('$name: the tab keeps it, and the changes of the others are saved', async ({ start, end }) => {
         await run('a', start, `INSERT INTO ${table} VALUES (1)`);
         expect(client.hasOpenTransaction('a')).toBe(true);
         await insertOthers();
         expect(client.hasOpenTransaction('b')).toBe(false);
         await run('a', ...end.split('; '));
         expect(client.hasOpenTransaction('a')).toBe(false);
         expect((await saved()).filter((id: number) => id >= 10)).toEqual([10, 11, 12, 13, 14, 15]);
      });

      it.each(hidden[engine.name].filter(({ start }) => start.startsWith('SET')))('$name: the setting holds for the next queries', async ({ start }) => {
         await run('a', start);
         expect(client.hasOpenTransaction('a')).toBe(true);
         await run('a', `INSERT INTO ${table} VALUES (1)`);
         await client.rollbackTab('a');
         expect(client.hasOpenTransaction('a')).toBe(false);
         expect(await saved()).toEqual([]);
      });

      it('is undone, and told, when the script fails', async () => {
         const script = isMssql ? ['EXEC it_script_begin'] : ['CALL it_script_begin()', `INSERT INTO ${table} VALUES (1)`, 'SELECT * FROM it_missing_table'];
         await expect(run('a', ...script)).rejects.toThrow(/rolled back/);
         expect(client.hasOpenTransaction('a')).toBe(false);
         await insertOthers();
         expect(await saved()).toEqual([10, 11, 12, 13, 14, 15]);
      });
   });
}
