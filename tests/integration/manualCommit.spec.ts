/** A tab with manual commit: it goes back to auto commit only without a transaction open */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} manual commit`, () => {
      const table = ['sqlite', 'firebird'].includes(engine.name) ? 'IT_MANUAL_TX' : `${engine.schema}.it_manual_tx`;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const run = (sql: string, tabUid?: string) => client.raw(sql, { schema: engine.schema, autocommit: !tabUid, tabUid });
      const count = async () => (await run(`SELECT * FROM ${table}`)).rows.length;

      beforeEach(async () => {
         client = await engine.connect();
         await run(`DROP TABLE ${table}`).catch((): void => undefined);
         await run(`CREATE TABLE ${table} (id INTEGER)`);
      });

      afterEach(async () => {
         await run(`DROP TABLE ${table}`);
         await client.destroy();
      });

      it('knows whether the tab has a transaction to end', async () => {
         expect(await client.isTabInTransaction('a')).toBe(false);
         await run(`INSERT INTO ${table} VALUES (1)`, 'a');
         expect(await client.isTabInTransaction('a')).toBe(true);
         await client.commitTab('a');
         expect(await client.isTabInTransaction('a')).toBe(false);
         expect(await count()).toBe(1);
      });

      it.each(['commit', 'rollback'])('goes back to auto commit after a %s', async action => {
         await run(`INSERT INTO ${table} VALUES (1)`, 'a');
         await client[`${action}Tab`]('a');
         await client.destroyConnectionToCommit('a');
         expect(await client.isTabInTransaction('a')).toBe(false);
         await client.raw(`INSERT INTO ${table} VALUES (2)`, { schema: engine.schema, autocommit: true, tabUid: 'a' });
         expect(await count()).toBe(action === 'commit' ? 2 : 1);
      });

      // Every statement of Firebird goes in the transaction of the tab, also a COMMIT
      it.skipIf(engine.name === 'firebird')('sees a transaction ended by a query', async () => {
         await run(`INSERT INTO ${table} VALUES (1)`, 'a');
         await run('COMMIT', 'a');
         expect(await client.isTabInTransaction('a')).toBe(false);
         await client.destroyConnectionToCommit('a');
         expect(await count()).toBe(1);
      });

      it.each(['COMMIT', 'ROLLBACK'])('is still manual after a %s of the user', async end => {
         const saved = end === 'COMMIT' ? 1 : 0;
         await run(`INSERT INTO ${table} VALUES (1)`, 'a');
         await run(end, 'a');
         await run(`INSERT INTO ${table} VALUES (2)`, 'a');
         expect(await client.isTabInTransaction('a')).toBe(true);
         await client.rollbackTab('a');
         await client.destroyConnectionToCommit('a');
         expect(await count()).toBe(saved);
      });

      it('is still manual after a COMMIT in the middle of a script', async () => {
         const go = engine.name === 'mssql' ? '\nGO\n' : ';\n';
         await run([`INSERT INTO ${table} VALUES (1)`, 'COMMIT', `INSERT INTO ${table} VALUES (2)`].join(go), 'a');
         expect(await client.isTabInTransaction('a')).toBe(true);
         await client.rollbackTab('a');
         await client.destroyConnectionToCommit('a');
         expect(await count()).toBe(1);
      });

      it.runIf(engine.name === 'sqlite')('lets the foreign keys be turned off after a COMMIT', async () => {
         await run('COMMIT', 'a');
         await run('PRAGMA foreign_keys = OFF', 'a');
         await run('BEGIN IMMEDIATE', 'a');
         const { rows } = await client.raw('PRAGMA foreign_keys', { autocommit: false, tabUid: 'a' });
         expect(Object.values(rows[0])).toEqual([0]);
         await client.rollbackTab('a');
      });

      it.skipIf(engine.name === 'firebird')('commits everything also after a BEGIN of the user', async () => {
         await run(engine.name === 'mssql' ? 'BEGIN TRANSACTION' : 'BEGIN', 'a');
         await run(`INSERT INTO ${table} VALUES (1)`, 'a');
         await client.commitTab('a');
         await client.destroyConnectionToCommit('a');
         expect(await count()).toBe(1);
      });
   });
}
