/**
 * VECTOR columns (MySQL 9.0, MariaDB 11.7): created by the designer DDL with their dimensions,
 * read back keeping them. Skipped on older servers (the docker ones): run against newer ones with
 * ANTARES_TEST_MYSQL_PORT / ANTARES_TEST_MARIADB_PORT.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_vectors';

for (const engine of getTestEngines().filter(e => e.name === 'mysql' || e.name === 'maria')) {
   describe.sequential(`${engine.name} VECTOR`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let supported = false;

      const field = (props: Record<string, unknown>) => ({
         schema,
         table: TABLE,
         orgName: props.name,
         nullable: true,
         unsigned: false,
         zerofill: false,
         default: null as string,
         numScale: null as number,
         ...props
      });

      const columns = async (): Promise<{ name: string; type: string; numLength: number }[]> =>
         client.getTableColumns({ schema, table: TABLE });

      beforeAll(async () => {
         client = await engine.connect();
         const { number } = await client.getVersion();
         supported = resolveCustomizations(engine.name, number).dataTypes.some(group => group.types.some(type => type.name === 'VECTOR'));
         await client.raw(`DROP TABLE IF EXISTS \`${schema}\`.\`${TABLE}\``);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE IF EXISTS \`${schema}\`.\`${TABLE}\``).catch((): null => null);
            await client.destroy();
         }
      });

      it('creates a VECTOR column and reads its dimensions back', async ({ skip }) => {
         if (!supported) skip();

         await client.createTable({
            schema,
            fields: [
               field({ name: 'id', type: 'INT', numLength: 11, nullable: false }),
               // MariaDB vector indexes need NOT NULL
               field({ name: 'embedding', type: 'VECTOR', numLength: 3, nullable: false })
            ],
            indexes: [{ name: 'PRIMARY', fields: ['id'], type: 'PRIMARY' }],
            foreigns: [],
            checks: [],
            options: { name: TABLE, comment: '', collation: 'utf8mb4_general_ci', engine: 'InnoDB' }
         });

         const embedding = (await columns()).find(c => c.name === 'embedding');
         expect(embedding).toMatchObject({ type: 'VECTOR', numLength: 3 });
      });

      it('keeps the dimensions when the column is changed', async ({ skip }) => {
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

         expect((await columns()).find(c => c.name === 'vec')).toMatchObject({ type: 'VECTOR', numLength: 3 });
      });
   });
}
