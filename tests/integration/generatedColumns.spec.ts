/**
 * Generated (computed) columns: read back by introspection with their expression and storage,
 * created and altered by the table designer (diffTableFields + createTable/alterTable).
 * PostgreSQL has them from 12 (STORED) and 18 (VIRTUAL), Firebird only virtual (COMPUTED BY).
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { TableField } from 'common/interfaces/antares';
import { diffTableFields } from 'common/libs/tableDiff';
import { featuresVersion } from 'common/libs/versionUtils';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_generated';

/** Expression without quotes, spaces and parentheses: engines store it in their own form */
const normalized = (expression: string) => expression.toLowerCase().replace(/[`"[\]\s()]/g, '');

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} generated columns`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let storages: string[] = [];

      const isFirebird = engine.name === 'firebird';
      const name = (n: string) => isFirebird ? n.toUpperCase() : n;
      const table = () => isFirebird
         ? `"${name(TABLE)}"`
         : `${client.dialect.quoteIdentifier(schema)}.${client.dialect.quoteIdentifier(TABLE)}`;

      /** Column definitions written by hand, per engine and storage */
      const definition = (column: string, expression: string, storage: string) => {
         if (isFirebird) return `${name(column)} COMPUTED BY (${expression.toUpperCase()})`;
         if (engine.name === 'mssql') return `${column} AS (${expression})${storage === 'STORED' ? ' PERSISTED' : ''}`;
         if (engine.name === 'pg') return `${column} int GENERATED ALWAYS AS (${expression}) ${storage}`;
         return `${column} INT AS (${expression}) ${storage}`;
      };

      const columns = async () => {
         const fields: { name: string; generated?: string; generatedStorage?: string; default: string }[] =
            await client.getTableColumns({ schema, table: name(TABLE) });
         return Object.fromEntries(fields.map(f => [f.name.toLowerCase(), f]));
      };

      beforeAll(async () => {
         client = await engine.connect();
         const version = await client.loadServerVersion();
         storages = resolveCustomizations(engine.name, featuresVersion(version)).generatedStorages ?? [];
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('reads the expression and the storage of generated columns', async ({ skip }) => {
         if (!storages.length) skip(); // PostgreSQL 11

         const generated = storages.map(storage => definition(`g_${storage.toLowerCase()}`, 'a * 2', storage));
         await client.raw(`CREATE TABLE ${table()} (${name('a')} INT, ${generated.join(', ')})`);

         const fields = await columns();
         expect(fields.a.generated).toBeUndefined();
         for (const storage of storages) {
            const field = fields[`g_${storage.toLowerCase()}`];
            expect(normalized(field.generated)).toBe('a*2');
            expect(field.generatedStorage).toBe(storage);
            expect(field.default ?? null).toBeNull();
         }
      });

      describe.sequential('table designer', () => {
         const noChanges = { additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] };
         const intType = ['mysql', 'maria', 'mssql'].includes(engine.name) ? 'INT' : 'INTEGER';
         const column = (n: string, props: Partial<TableField> = {}): TableField => ({
            _antares_id: n,
            name: name(n),
            type: intType,
            nullable: true,
            default: null,
            unsigned: false,
            zerofill: false,
            autoIncrement: false,
            numLength: null,
            charLength: null,
            ...props
         } as TableField);
         const a = () => name('a');
         const storage = () => storages.includes('VIRTUAL') ? 'VIRTUAL' : 'STORED';

         /** Columns as the table props tab holds them (ids by lowercase name, as `column()` gives them) */
         const designerFields = async () => {
            const fields: TableField[] = await client.getTableColumns({ schema, table: name(TABLE) });
            return fields.map(f => ({ ...f, _antares_id: f.name.toLowerCase() }));
         };

         const alter = async (local: TableField[]) => {
            const original = await designerFields();
            const { additions, changes, deletions } = diffTableFields(original, local);
            await client.alterTable({
               schema,
               table: name(TABLE),
               additions,
               changes,
               deletions,
               tableStructure: { name: name(TABLE), fields: local, foreigns: [], indexes: [] },
               indexChanges: noChanges,
               foreignChanges: noChanges,
               checkChanges: noChanges,
               options: {}
            });
         };

         const row = async () => {
            const { rows } = await client.raw(`SELECT * FROM ${table()}`);
            return Object.fromEntries(Object.entries(rows[0]).map(([key, value]) => [key.toLowerCase(), value == null ? value : Number(value)]));
         };

         beforeAll(async () => {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         });

         it('creates a table with a generated column', async ({ skip }) => {
            if (!storages.length) skip();

            await client.createTable({
               schema,
               fields: [column('a'), column('p'), column('g', { generated: `${a()} * 2`, generatedStorage: storage() })],
               foreigns: [],
               indexes: [],
               checks: [],
               options: { name: name(TABLE), comment: '', collation: 'utf8mb4_general_ci', engine: 'InnoDB' }
            });
            await client.raw(`INSERT INTO ${table()} (${a()}, ${name('p')}) VALUES (3, 7)`);

            const fields = await columns();
            expect(normalized(fields.g.generated)).toBe('a*2');
            expect(fields.g.generatedStorage).toBe(storage());
            expect(await row()).toEqual({ a: 3, p: 7, g: 6 });
         });

         it('adds, renames and changes the expression of generated columns', async ({ skip }) => {
            if (!storages.length) skip();

            const fields = await designerFields();
            const g = fields.find(f => f._antares_id === 'g');
            await alter([
               ...fields.filter(f => f !== g),
               { ...g, name: name('g2'), generated: `${a()} * 3` },
               column('h', { generated: `${a()} + 1`, generatedStorage: storage() })
            ]);

            const after = await columns();
            expect(normalized(after.g2.generated)).toBe('a*3');
            expect(normalized(after.h.generated)).toBe('a+1');
            expect(await row()).toMatchObject({ a: 3, p: 7, g2: 9, h: 4 });
         });

         it('changes the storage of a generated column', async ({ skip }) => {
            if (storages.length < 2) skip();

            const fields = await designerFields();
            await alter(fields.map(f => f._antares_id === 'h' ? { ...f, generatedStorage: 'STORED' as const } : f));

            expect((await columns()).h.generatedStorage).toBe('STORED');
            expect(await row()).toMatchObject({ h: 4 });
         });

         it('turns a regular column into a generated one', async ({ skip }) => {
            if (!storages.length) skip();

            const fields = await designerFields();
            await alter(fields.map(f => f._antares_id === 'p' ? { ...f, generated: `${a()} - 1`, generatedStorage: storage() } : f));

            expect(normalized((await columns()).p.generated)).toBe('a-1');
            expect(await row()).toMatchObject({ p: 2 });
            // Engines that can position columns keep it in its place
            if (['mysql', 'maria', 'sqlite'].includes(engine.name))
               expect(Object.keys(await columns())).toEqual(['a', 'p', 'g2', 'h']);
         });

         it('writes back expressions with string literals as they are read', async ({ skip }) => {
            if (!['mysql', 'maria'].includes(engine.name)) skip();

            await client.raw(`ALTER TABLE ${table()} ADD COLUMN q VARCHAR(40) AS (CONCAT('#', a, 'it''s')) VIRTUAL`);
            const fields = await designerFields();
            await alter(fields.map(f => f._antares_id === 'q' ? { ...f, comment: 'changed' } : f));

            expect(await row()).toMatchObject({ a: 3 });
            const { rows } = await client.raw(`SELECT q FROM ${table()}`);
            expect(rows[0].q).toBe('#3it\'s');
            await client.raw(`ALTER TABLE ${table()} DROP COLUMN q`);
         });

         it('marks generated columns in the fields of query results (read only in the grid)', async ({ skip }) => {
            if (!storages.length) skip();

            const result = await client.raw(`SELECT * FROM ${table()}`, { details: true, schema });
            const fields: { name: string; generated?: string }[] = (Array.isArray(result) ? result[0] : result).fields;
            const generated = Object.fromEntries(fields.map(f => [f.name.toLowerCase(), !!f.generated]));
            expect(generated).toEqual({ a: false, p: true, g2: true, h: true });
         });

         it('drops a generated column', async ({ skip }) => {
            if (!storages.length) skip();

            const fields = await designerFields();
            await alter(fields.filter(f => f._antares_id !== 'g2'));

            expect(Object.keys(await columns())).not.toContain('g2');
         });
      });
   });
}
