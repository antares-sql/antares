/**
 * Firebird 5 partial indexes (CREATE [UNIQUE] INDEX ... WHERE), as the table props tab sends them:
 * created, read back, changed and dropped. Enabled by a version override of the customizations.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'IT_FB_PARTIAL';

for (const engine of getTestEngines().filter(e => e.name === 'firebird')) {
   describe.sequential('firebird partial indexes', () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let supported = false;
      const noChanges = { additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] };

      const readIndexes = async () => {
         const rows: { name: string; column: string; type: string; where?: string }[] = await client.getTableIndexes({ schema, table: TABLE });
         return rows
            .filter(row => row.type !== 'PRIMARY')
            .reduce((acc, row) => {
               const index = acc.find(i => i.name === row.name);
               if (index) index.fields.push(row.column);
               else acc.push({ name: row.name, type: row.type, fields: [row.column], ...(row.where ? { where: row.where } : {}) });
               return acc;
            }, [] as { name: string; type: string; fields: string[]; where?: string }[]);
      };

      const alterIndexes = async (indexChanges: Record<string, unknown[]>) => {
         const fields = await client.getTableColumns({ schema, table: TABLE });
         const indexes = await readIndexes();
         await client.alterTable({
            schema,
            table: TABLE,
            additions: [],
            changes: [],
            deletions: [],
            tableStructure: {
               name: TABLE,
               fields,
               foreigns: [],
               indexes: [
                  { name: 'PK_IT_FB_PARTIAL', type: 'PRIMARY', fields: ['ID'] },
                  ...indexes.filter(i => ![...(indexChanges.deletions ?? []), ...(indexChanges.changes ?? [])].some((d: { name: string }) => d.name === i.name)),
                  ...(indexChanges.changes ?? []),
                  ...(indexChanges.additions ?? [])
               ]
            },
            indexChanges: { ...noChanges, ...indexChanges },
            foreignChanges: noChanges,
            checkChanges: noChanges,
            options: {}
         });
      };

      beforeAll(async () => {
         client = await engine.connect();
         const { number } = await client.getVersion();
         supported = !!resolveCustomizations('firebird', number).partialIndexes;
         await client.raw(`DROP TABLE "${TABLE}"`).catch((): null => null);
         await client.raw(`CREATE TABLE "${TABLE}" ("ID" INTEGER NOT NULL CONSTRAINT "PK_IT_FB_PARTIAL" PRIMARY KEY, "EMAIL" VARCHAR(100), "DELETED" INTEGER)`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE "${TABLE}"`).catch((): null => null);
            await client.destroy();
         }
      });

      it('is enabled from Firebird 5', () => {
         expect(resolveCustomizations('firebird', '4.0.5').partialIndexes).toBe(false);
         expect(resolveCustomizations('firebird', '5.0.1').partialIndexes).toBe(true);
      });

      it('adds a partial unique index and reads its condition back', async ({ skip }) => {
         if (!supported) skip();
         await alterIndexes({ additions: [{ name: 'EMAIL_UQ', type: 'UNIQUE', fields: ['EMAIL'], where: '"DELETED" = 0' }] });

         expect(await readIndexes()).toEqual([{ name: 'EMAIL_UQ', type: 'UNIQUE', fields: ['EMAIL'], where: '"DELETED" = 0' }]);

         await client.raw(`INSERT INTO "${TABLE}" ("ID", "EMAIL", "DELETED") VALUES (1, 'a@b.c', 1)`);
         await client.raw(`INSERT INTO "${TABLE}" ("ID", "EMAIL", "DELETED") VALUES (2, 'a@b.c', 1)`);
         await client.raw(`INSERT INTO "${TABLE}" ("ID", "EMAIL", "DELETED") VALUES (3, 'a@b.c', 0)`);
         await expect(client.raw(`INSERT INTO "${TABLE}" ("ID", "EMAIL", "DELETED") VALUES (4, 'a@b.c', 0)`)).rejects.toThrow();
      });

      it('turns the partial index into a unique constraint and back', async ({ skip }) => {
         if (!supported) skip();
         await client.raw(`DELETE FROM "${TABLE}" WHERE "ID" <> 3`);

         const [partial] = await readIndexes();
         await alterIndexes({ changes: [{ ...partial, where: undefined, oldName: partial.name, oldType: partial.type, oldWhere: partial.where }] });
         expect(await readIndexes()).toEqual([{ name: 'EMAIL_UQ', type: 'UNIQUE', fields: ['EMAIL'] }]);

         const [unique] = await readIndexes();
         await alterIndexes({ changes: [{ ...unique, where: '"DELETED" = 0', oldName: unique.name, oldType: unique.type }] });
         expect((await readIndexes())[0].where).toBe('"DELETED" = 0');
      });

      it('adds a partial plain index and drops both', async ({ skip }) => {
         if (!supported) skip();
         await alterIndexes({ additions: [{ name: 'ACTIVE_IX', type: 'INDEX', fields: ['ID'], where: '"DELETED" = 0' }] });
         expect((await readIndexes()).find(i => i.name === 'ACTIVE_IX')).toMatchObject({ type: 'INDEX', where: '"DELETED" = 0' });

         await alterIndexes({ deletions: await readIndexes() });
         expect(await readIndexes()).toEqual([]);
      });
   });
}
