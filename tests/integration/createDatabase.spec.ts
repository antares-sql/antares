/**
 * New database from the tools menu, against the real servers: created with any name, listed, and connected to.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const NAME = 'It new "db" ]x';

for (const engine of getTestEngines().filter(e => e.customizations.databaseAdd)) {
   describe.sequential(`${engine.name} database creation`, () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const quoted = engine.name === 'mssql' ? `[${NAME.replaceAll(']', ']]')}]` : `"${NAME.replaceAll('"', '""')}"`;
      const drop = () => client.raw(`DROP DATABASE IF EXISTS ${quoted}`);

      beforeAll(async () => {
         client = await engine.connect();
         await drop();
      });

      afterAll(async () => {
         if (!client) return;
         await drop();
         await client.destroy();
      });

      it('creates a database that is listed and can be opened', async () => {
         await client.createDatabase({ name: NAME });
         expect(await client.getDatabases()).toContain(NAME);

         const other = await engine.connect({ overrides: { database: NAME } });
         const { rows } = await other.raw(engine.name === 'mssql' ? 'SELECT DB_NAME() AS name' : 'SELECT current_database() AS name');
         await other.destroy();
         expect(rows[0].name).toBe(NAME);
      });

      it('fails if the name is taken', async () => {
         await expect(client.createDatabase({ name: NAME })).rejects.toThrow(/exists/);
      });
   });
}
