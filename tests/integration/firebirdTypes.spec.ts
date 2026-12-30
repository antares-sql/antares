/**
 * Firebird 3/4 types (BOOLEAN, INT128, DECFLOAT, TIME/TIMESTAMP WITH TIME ZONE): read back by
 * introspection (they used to be UNKNOWN), created by the designer DDL and offered on Firebird 4+.
 * On Firebird 3 (legacy test profile) only the types offered are checked.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_fb_types';

for (const engine of getTestEngines().filter(e => e.name === 'firebird')) {
   describe.sequential('firebird types', () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;

      const field = (name: string, type: string, props: Record<string, unknown> = {}) => ({
         schema,
         table: TABLE,
         name,
         orgName: name,
         type,
         nullable: true,
         unsigned: false,
         zerofill: false,
         default: null as string,
         numScale: null as number,
         ...props
      });

      const columnTypes = async () => {
         const columns: { name: string; type: string; numPrecision: number; numScale: number }[] = await client.getTableColumns({ schema, table: TABLE });
         return Object.fromEntries(columns.map(c => [c.name, c.type]));
      };

      let firebird4: boolean;

      beforeAll(async () => {
         client = await engine.connect();
         await client.loadServerVersion();
         firebird4 = client.isServerVersionInRange({ minVersion: '4.0' });
         await client.raw(`DROP TABLE "${TABLE}"`).catch((): null => null);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE "${TABLE}"`).catch((): null => null);
            await client.destroy();
         }
      });

      it('offers the Firebird 4 types on the server version', async () => {
         const { number } = await client.getVersion();
         const names = resolveCustomizations('firebird', number).dataTypes.flatMap(group => group.types.map(type => type.name));
         const firebird4Types = ['INT128', 'DECFLOAT(16)', 'DECFLOAT(34)', 'TIME WITH TIME ZONE', 'TIMESTAMP WITH TIME ZONE'];
         expect(names).toContain('BOOLEAN');
         if (firebird4) expect(names).toEqual(expect.arrayContaining(firebird4Types));
         else expect(names.filter(name => firebird4Types.includes(name))).toEqual([]);
         expect(resolveCustomizations('firebird', '3.0.12').dataTypes.flatMap(group => group.types.map(type => type.name)))
            .not.toContain('INT128');
      });

      it('creates the columns and reads their types back', async ({ skip }) => {
         if (!firebird4) skip();
         await client.createTable({
            schema,
            fields: [
               field('FLAG', 'BOOLEAN'),
               field('BIG', 'INT128'),
               field('D16', 'DECFLOAT(16)'),
               field('D34', 'DECFLOAT(34)'),
               field('T_TZ', 'TIME WITH TIME ZONE'),
               field('TS_TZ', 'TIMESTAMP WITH TIME ZONE')
            ],
            indexes: [],
            foreigns: [],
            checks: [],
            options: { name: TABLE }
         });
         await client.raw(`ALTER TABLE "${TABLE}" ADD "AMOUNT" NUMERIC(30, 2)`);

         expect(await columnTypes()).toEqual({
            FLAG: 'BOOLEAN',
            BIG: 'INT128',
            D16: 'DECFLOAT(16)',
            D34: 'DECFLOAT(34)',
            T_TZ: 'TIME WITH TIME ZONE',
            TS_TZ: 'TIMESTAMP WITH TIME ZONE',
            // Stored as INT128 (precision over 18)
            AMOUNT: 'NUMERIC'
         });
      });

      it('keeps the DECFLOAT precision when a column is changed', async ({ skip }) => {
         if (!firebird4) skip();
         const fields = await client.getTableColumns({ schema, table: TABLE });
         const d16 = fields.find((c: { name: string }) => c.name === 'D16');
         const renamed = { ...d16, name: 'D16B', orgName: 'D16' };

         await client.alterTable({
            schema,
            table: TABLE,
            additions: [],
            changes: [renamed],
            deletions: [],
            tableStructure: { name: TABLE, fields: fields.map((c: { name: string }) => c.name === 'D16' ? renamed : c), foreigns: [], indexes: [] },
            indexChanges: { additions: [], changes: [], deletions: [] },
            foreignChanges: { additions: [], changes: [], deletions: [] },
            checkChanges: { additions: [], changes: [], deletions: [] },
            options: {}
         });

         expect((await columnTypes()).D16B).toBe('DECFLOAT(16)');
      });

      it('reads TIME values as text', async () => {
         const { rows } = await client.raw('SELECT CAST(\'10:20:30.1234\' AS TIME) AS T FROM RDB$DATABASE');
         expect(rows[0].T).toBe('10:20:30.1234');
      });

      it('reads time zone values as text, with their time zone', async ({ skip }) => {
         if (!firebird4) skip();
         const { rows } = await client.raw(`SELECT CAST('2024-01-01 10:00:00.1234 Europe/Rome' AS TIMESTAMP WITH TIME ZONE) AS TS,
            CAST('10:20:30.5 +02:00' AS TIME WITH TIME ZONE) AS T FROM RDB$DATABASE`);
         expect(rows[0]).toEqual({ TS: '2024-01-01 10:00:00.1234 Europe/Rome', T: '10:20:30.5000 +02:00' });
      });
   });
}
