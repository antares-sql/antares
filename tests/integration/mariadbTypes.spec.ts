/**
 * MariaDB-only types (UUID 10.7, INET4 10.10, INET6 10.5): created from the table designer
 * parameters, read back by introspection and offered by the resolved customizations (#1080).
 * Older servers (legacy test profile) only check that the types are not offered.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_maria_types';

for (const engine of getTestEngines().filter(e => e.name === 'maria')) {
   describe.sequential(`${engine.name} versioned types`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let version: { number: string; name: string; flavor?: string };
      /** All three types available (INET4 is the newest) */
      let hasTypes: boolean;

      const field = (props: Record<string, unknown>) => ({
         schema,
         table: TABLE,
         alias: props.name,
         tableAlias: TABLE,
         orgTable: TABLE,
         orgName: props.name,
         nullable: true,
         unsigned: false,
         zerofill: false,
         default: null as string,
         numScale: null as number,
         ...props
      });

      beforeAll(async () => {
         client = await engine.connect();
         version = await client.loadServerVersion();
         hasTypes = client.isServerVersionInRange({ minVersion: '10.10' });
         await client.raw(`DROP TABLE IF EXISTS \`${schema}\`.\`${TABLE}\``);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE IF EXISTS \`${schema}\`.\`${TABLE}\``).catch((): null => null);
            await client.destroy();
         }
      });

      it('detects MariaDB from the version', () => {
         expect(version.flavor).toBe('maria');
      });

      it('offers the types of the server version', () => {
         const names = resolveCustomizations('maria', version.number).dataTypes.flatMap(group => group.types.map(type => type.name));
         if (hasTypes) expect(names).toEqual(expect.arrayContaining(['UUID', 'INET4', 'INET6']));
         if (!client.isServerVersionInRange({ minVersion: '10.5' })) expect(names.filter(name => ['UUID', 'INET4', 'INET6'].includes(name))).toEqual([]);
      });

      it('creates and reads back UUID, INET4 and INET6 columns', async ({ skip }) => {
         if (!hasTypes) skip();
         await client.createTable({
            schema,
            fields: [
               field({ name: 'id', type: 'UUID', nullable: false }),
               field({ name: 'ip4', type: 'INET4' }),
               field({ name: 'ip6', type: 'INET6' })
            ],
            indexes: [{ name: 'PRIMARY', fields: ['id'], type: 'PRIMARY' }],
            foreigns: [],
            checks: [],
            options: { name: TABLE, comment: '', collation: 'utf8mb4_general_ci', engine: 'InnoDB' }
         });

         const columns: { name: string; type: string }[] = await client.getTableColumns({ schema, table: TABLE });
         expect(columns.map(({ name, type }) => ({ name, type }))).toEqual([
            { name: 'id', type: 'UUID' },
            { name: 'ip4', type: 'INET4' },
            { name: 'ip6', type: 'INET6' }
         ]);

         await client.raw(`INSERT INTO \`${schema}\`.\`${TABLE}\` VALUES ('123e4567-e89b-12d3-a456-426614174000', '192.168.0.1', '::1')`);
         const { rows } = await client.raw(`SELECT * FROM \`${schema}\`.\`${TABLE}\``);
         expect(rows[0]).toMatchObject({ id: '123e4567-e89b-12d3-a456-426614174000', ip4: '192.168.0.1', ip6: '::1' });
      });

      it('adds a column of a versioned type', async ({ skip }) => {
         if (!hasTypes) skip();
         const columns = await client.getTableColumns({ schema, table: TABLE });
         const ref = field({ name: 'ref', type: 'UUID', after: 'ip6' });

         await client.alterTable({
            schema,
            table: TABLE,
            additions: [ref],
            changes: [],
            deletions: [],
            tableStructure: { name: TABLE, fields: [...columns, ref], foreigns: [], indexes: [] },
            indexChanges: { additions: [], changes: [], deletions: [] },
            foreignChanges: { additions: [], changes: [], deletions: [] },
            checkChanges: { additions: [], changes: [], deletions: [] },
            options: {}
         });

         const after: { name: string; type: string }[] = await client.getTableColumns({ schema, table: TABLE });
         expect(after.find(c => c.name === 'ref')?.type).toBe('UUID');
      });
   });
}
