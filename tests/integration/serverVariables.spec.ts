/**
 * Server settings shown by the Variables tool (read only) and the default collation read on connect.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const collationEngines = ['mysql', 'maria'];

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} server variables`, () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;

      beforeAll(async () => {
         client = await engine.connect();
      });

      afterAll(async () => {
         if (client) await client.destroy();
      });

      it('lists the server settings with the declared columns', async () => {
         const { columns, rows } = await client.getVariables();

         expect(rows.length).toBeGreaterThan(0);
         expect(columns.slice(0, 2)).toEqual(['name', 'value']);
         for (const row of rows) {
            expect(typeof row.name).toBe('string');
            expect(typeof row.value).toBe('string');
         }
         for (const column of columns)
            expect(rows.some((row: Record<string, unknown>) => row[column] !== undefined), column).toBe(true);
      });

      it('reads the default collation', async () => {
         const collation = await client.getDefaultCollation();

         if (collationEngines.includes(engine.name)) {
            expect(typeof collation).toBe('string');
            expect(collation.length).toBeGreaterThan(0);
         }
         else
            expect(collation).toBeNull();
      });
   });
}
