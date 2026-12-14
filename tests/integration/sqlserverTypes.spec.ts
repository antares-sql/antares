/**
 * SQL Server 2025 types (JSON, VECTOR): created by the designer DDL and read back, VECTOR keeping its
 * dimensions (it is stored as VARBINARY). Skipped on older servers (the docker one): run against
 * SQL Server 2025 with ANTARES_TEST_SQLSERVER_PORT.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_mssql_2025_types';

for (const engine of getTestEngines().filter(e => e.name === 'mssql')) {
   describe.sequential('mssql 2025 types', () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let supported = false;

      const field = (props: Record<string, unknown>) => ({
         schema,
         table: TABLE,
         orgName: props.name,
         nullable: true,
         default: null as string,
         numScale: null as number,
         ...props
      });

      const columns = async (): Promise<{ name: string; type: string; charLength: number }[]> =>
         client.getTableColumns({ schema, table: TABLE });

      beforeAll(async () => {
         client = await engine.connect();
         const { number, featuresVersion } = await client.getVersion();
         const names = resolveCustomizations('mssql', featuresVersion ?? number).dataTypes.flatMap(group => group.types.map(type => type.name));
         supported = names.includes('VECTOR') && names.includes('JSON');
         await client.raw(`DROP TABLE IF EXISTS [${schema}].[${TABLE}]`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE IF EXISTS [${schema}].[${TABLE}]`).catch((): null => null);
            await client.destroy();
         }
      });

      it('creates JSON and VECTOR columns and reads them back', async ({ skip }) => {
         if (!supported) skip();

         await client.createTable({
            schema,
            fields: [
               field({ name: 'id', type: 'INT', nullable: false }),
               field({ name: 'doc', type: 'JSON' }),
               field({ name: 'embedding', type: 'VECTOR', charLength: 3 })
            ],
            indexes: [{ name: 'PRIMARY', fields: ['id'], type: 'PRIMARY' }],
            foreigns: [],
            checks: [],
            options: { name: TABLE, comment: '' }
         });

         const byName = Object.fromEntries((await columns()).map(c => [c.name, c]));
         expect(byName.doc).toMatchObject({ type: 'JSON' });
         expect(byName.embedding).toMatchObject({ type: 'VECTOR', charLength: 3 });
      });

      it('keeps the VECTOR dimensions when the column is changed', async ({ skip }) => {
         if (!supported) skip();

         const fields = await columns();
         const embedding = fields.find(c => c.name === 'embedding');
         const renamed = { ...embedding, name: 'vec', orgName: 'embedding' };

         await client.alterTable({
            schema,
            table: TABLE,
            additions: [],
            changes: [renamed],
            deletions: [],
            tableStructure: { name: TABLE, fields: fields.map(c => c.name === 'embedding' ? renamed : c), foreigns: [], indexes: [] },
            indexChanges: { additions: [], changes: [], deletions: [] },
            foreignChanges: { additions: [], changes: [], deletions: [] },
            checkChanges: { additions: [], changes: [], deletions: [] },
            options: {}
         });

         expect((await columns()).find(c => c.name === 'vec')).toMatchObject({ type: 'VECTOR', charLength: 3 });
      });
   });
}
