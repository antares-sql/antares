/** Foreign keys on two columns: read once per column, and created as one constraint */
import { CreateTableParams, TableField, TableForeign } from 'common/interfaces/antares';
import { diffTableForeigns } from 'common/libs/tableDiff';
import { getTestProfile } from 'common/libs/testConnections';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const INTEGER = { mysql: 'INT', maria: 'INT', pg: 'INTEGER', sqlite: 'INTEGER', firebird: 'INTEGER', mssql: 'INT', duckdb: 'INTEGER' };

for (const engine of getTestEngines()) {
   describe(`${engine.name} composite foreign keys`, () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const { schema } = engine;
      const parent = 'It_ck_parent';
      const child = 'It_ck_child';
      const drop = async () => {
         for (const table of [child, parent])
            await client.dropTable({ schema, table }).catch((): null => null);
      };

      const field = (table: string, name: string, order: number) => ({
         name, table, schema, order, type: INTEGER[engine.name], nullable: false, default: null, numScale: null
      }) as unknown as TableField;
      const options = (name: string) => ({
         name, comment: '', collation: engine.customizations.collations ? 'utf8mb4_general_ci' : '', engine: 'InnoDB', autoIncrement: 0
      }) as unknown as CreateTableParams['options'];
      const foreign = (column: string, refField: string) => ({
         constraintName: 'It_ck_fk', schema, table: child, field: column, refSchema: schema, refTable: parent, refField, onUpdate: 'NO ACTION', onDelete: 'NO ACTION'
      }) as TableForeign;
      const pairs = async () => (await client.getKeyUsage({ schema, table: child }) as TableForeign[]).map(key => `${key.field} -> ${key.refTable}.${key.refField}`);

      beforeAll(async () => {
         client = await engine.connect();
         await client.loadServerVersion();
         await drop();
         await client.createTable({
            schema,
            fields: [field(parent, 'Shop', 1), field(parent, 'Nr', 2)],
            indexes: [{ name: 'It_ck_parent_pk', type: 'PRIMARY', fields: ['Shop', 'Nr'] }],
            foreigns: [],
            checks: [],
            options: options(parent)
         } as CreateTableParams);
      });

      afterAll(async () => {
         await drop();
         await client.destroy();
         engine.cleanup?.();
      });

      it('are created as one constraint and read once per column', async () => {
         await client.createTable({
            schema,
            fields: [field(child, 'Id', 1), field(child, 'ParentNr', 2), field(child, 'ParentShop', 3)],
            indexes: [
               { name: 'It_ck_child_pk', type: 'PRIMARY', fields: ['Id'] },
               { name: 'It_ck_index', type: 'INDEX', fields: ['ParentNr'] }
            ],
            foreigns: [foreign('ParentShop', 'Shop'), foreign('ParentNr', 'Nr')],
            checks: [{ name: 'It_ck_check', clause: `${client.dialect.quoteIdentifier('Id')} > 0` }],
            options: options(child)
         } as CreateTableParams);

         expect(await pairs()).toEqual([`ParentShop -> ${parent}.Shop`, `ParentNr -> ${parent}.Nr`]);
      });

      // MySQL 5.7 reads the checks and ignores them
      const checked = ['pg', 'maria', 'mssql', 'duckdb', ...getTestProfile() === 'legacy' ? [] : ['mysql']];
      it.runIf(checked.includes(engine.name))('keep the checks of the new table', async () => {
         const insert = (id: number) => client.raw(`INSERT INTO ${client.dialect.quoteIdentifier(schema)}.${client.dialect.quoteIdentifier(child)} VALUES (${id}, 1, 1)`);
         await client.raw(`INSERT INTO ${client.dialect.quoteIdentifier(schema)}.${client.dialect.quoteIdentifier(parent)} VALUES (1, 1)`);
         await insert(1);
         await expect(insert(-1)).rejects.toThrow();
      });

      it.runIf(engine.name === 'sqlite')('stay one constraint when the table is changed', async () => {
         const [fields, foreigns] = [await client.getTableColumns({ schema, table: child }), await client.getKeyUsage({ schema, table: child })];
         const none = { additions: [], changes: [], deletions: [] } as never;
         await client.alterTable({
            schema,
            table: child,
            additions: [],
            changes: [],
            deletions: [],
            tableStructure: { name: child, fields, foreigns, indexes: [{ name: 'PRIMARY', type: 'PRIMARY', fields: ['Id'] }] },
            indexChanges: none,
            foreignChanges: none,
            checkChanges: none,
            options: {}
         });
         expect(await pairs()).toEqual([`ParentShop -> ${parent}.Shop`, `ParentNr -> ${parent}.Nr`]);
      });

      describe('edited in a table', () => {
         const editKeys = async (edit: (rows: TableForeign[]) => TableForeign[]) => {
            const [fields, current] = [await client.getTableColumns({ schema, table: child }), await client.getKeyUsage({ schema, table: child })];
            const saved = (current as TableForeign[]).map((row, i) => ({ ...row, _antares_id: `key${i}` }));
            const { foreigns, ...foreignChanges } = diffTableForeigns(saved, edit(saved.map(row => ({ ...row }))));
            const none = { additions: [], changes: [], deletions: [] } as never;
            await client.alterTable({
               schema,
               table: child,
               additions: [],
               changes: [],
               deletions: [],
               tableStructure: { name: child, fields, foreigns, indexes: [{ name: 'It_ck_child_pk', type: 'PRIMARY', fields: ['Id'] }] },
               indexChanges: none,
               foreignChanges,
               checkChanges: none,
               options: {}
            });
         };
         const keys = async () => (await client.getKeyUsage({ schema, table: child }) as TableForeign[])
            .map(key => [key.constraintName, key.field, key.refField, key.onDelete]);
         // DuckDB has no actions, and like SQLite it doesn't keep the names
         const hasNames = !['sqlite', 'duckdb'].includes(engine.name);
         const expectPair = async (name: string, onDelete: string) => {
            const rows = await keys();
            expect(rows.map(([, field, refField]) => [field, refField])).toEqual([['ParentShop', 'Shop'], ['ParentNr', 'Nr']]);
            expect(new Set(rows.map(([constraint]) => constraint)).size).toBe(1);
            if (hasNames) expect(rows[0][0]).toBe(name);
            if (engine.name !== 'duckdb') expect(rows.map(row => row[3])).toEqual([onDelete, onDelete]);
         };

         it('change with all of their columns, from any of them', async () => {
            const [onDelete, name] = [engine.name === 'duckdb' ? 'NO ACTION' : 'CASCADE', 'It_ck_fk2'];
            await editKeys(([first, second]) => [first, { ...second, onDelete, constraintName: name }]);
            await expectPair(name, onDelete);
         });

         it('are removed', async () => {
            await editKeys(() => []);
            expect(await keys()).toEqual([]);
         });

         it('are added as one constraint', async () => {
            await editKeys(() => [foreign('ParentShop', 'Shop'), foreign('ParentNr', 'Nr')].map((row, i) => ({ ...row, _antares_id: `new${i}` })));
            await expectPair('It_ck_fk', (await keys())[0][3]);
         });
      });
   });
}
