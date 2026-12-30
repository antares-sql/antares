/**
 * SQL Server specific behavior: batches split on GO, several result sets per batch, date/time values,
 * result columns traced back to their tables, query tab transactions and query cancellation.
 * Introspection is checked on the AdventureWorksLT sample when it is loaded (npm run test:db:samples).
 */
import { groupTableIndexes } from 'common/libs/tableIndexes';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createClient, getEngine } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_mssql_values';

for (const engine of getTestEngines().filter(e => e.name === 'mssql')) {
   describe.sequential('sqlserver specifics', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let samples: any;

      beforeAll(async () => {
         client = await engine.connect();
         await client.raw(`DROP TABLE IF EXISTS dbo.${TABLE}`);
         await client.raw(`
            CREATE TABLE dbo.${TABLE} (
               id INT IDENTITY(1, 1) PRIMARY KEY,
               label NVARCHAR(50) NOT NULL DEFAULT (N'none'),
               amount DECIMAL(10, 2) NULL,
               flag BIT NOT NULL DEFAULT ((0)),
               happened DATETIME2(7) NULL,
               day DATE NULL,
               moment TIME(3) NULL,
               offset DATETIMEOFFSET NULL,
               guid UNIQUEIDENTIFIER NULL,
               data VARBINARY(MAX) NULL,
               doubled AS (amount * 2)
            )
         `);

         try {
            samples = await engine.connect({ overrides: { database: 'AdventureWorksLT' } });
         }
         catch {
            samples = null;
         }
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE IF EXISTS dbo.${TABLE}`).catch((): null => null);
            await client.destroy();
         }
         await samples?.destroy();
      });

      it('runs every GO batch and returns each result set', async () => {
         const results = await client.raw('SELECT 1 AS a SELECT 2 AS b\nGO\nSELECT 3 AS c');
         expect(results.map((r: { rows: unknown[] }) => r.rows)).toEqual([[{ a: 1 }], [{ b: 2 }], [{ c: 3 }]]);
      });

      it('keeps GO inside strings and comments', async () => {
         const { rows } = await client.raw('SELECT N\'\nGO\n\' AS a /*\nGO\n*/');
         expect(rows[0].a).toBe('\nGO\n');
      });

      it('reports the affected rows of batches without result sets', async () => {
         const result = await client.raw(`INSERT INTO dbo.${TABLE} (label) VALUES (N'a'), (N'b')`);
         expect(result.report).toEqual({ affectedRows: 2 });
         await client.raw(`DELETE FROM dbo.${TABLE}`);
      });

      it('returns columns with the same name as distinct fields', async () => {
         const { rows, fields } = await client.raw('SELECT 1 AS id, 2 AS id');
         expect(fields.map((f: { alias: string }) => f.alias)).toEqual(['id', 'id_2']);
         expect(rows[0]).toEqual({ id: 1, id_2: 2 });
      });

      // In one INSERT the values of a column would get a common type
      it('dumps the values of a sql_variant with their types', async () => {
         const file = path.join(os.tmpdir(), `antares-it-variants-${process.pid}.sql`);
         const read = async () => (await client.raw('SELECT CONVERT(VARCHAR(20), SQL_VARIANT_PROPERTY(v, \'BaseType\')) + CONVERT(VARCHAR(50), CONVERT(VARBINARY(30), v), 1) AS v FROM it_variants ORDER BY id')).rows;
         try {
            await client.raw('CREATE TABLE it_variants (id INT PRIMARY KEY, v SQL_VARIANT)');
            for (const [i, value] of ['CAST(\'2024-05-01\' AS DATE)', 'CAST(1.2345 AS MONEY)', 'N\'a\'', '1', 'NULL', '0x0F', 'CAST(0.1 AS FLOAT)', 'CAST(1.50 AS DECIMAL(5,2))'].entries())
               await client.raw(`INSERT INTO it_variants VALUES (${i}, ${value})`);
            const before = await read();
            const tables = [{ table: 'it_variants', includeStructure: true, includeContent: true, includeDropStatement: true }];
            await getEngine('mssql').createExporter(client as never, tables, {
               schema: 'dbo', tables, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'rows'
            } as never).run();
            for (const batch of fs.readFileSync(file, 'utf8').split(/^GO$/m)) if (batch.trim()) await client.raw(batch, { split: false });
            expect(await read()).toEqual(before);
         }
         finally {
            fs.rmSync(file, { force: true });
            await client.raw('DROP TABLE IF EXISTS it_variants');
         }
      });

      it('reads date and time values as stored, with their precision', async () => {
         await client.raw(`
            INSERT INTO dbo.${TABLE} (label, happened, day, moment, offset)
            VALUES (N'dates', '2024-02-29 23:59:58.1234567', '2024-02-29', '10:11:12.345', '2024-01-01 10:00:00.5 +02:00')
         `);
         const { rows } = await client.raw(`SELECT happened, day, moment, offset FROM dbo.${TABLE} WHERE label = N'dates'`);
         expect(rows[0]).toEqual({
            happened: '2024-02-29 23:59:58.1234567',
            day: '2024-02-29',
            moment: '10:11:12.345',
            offset: '2024-01-01 10:00:00.5000000 +02:00'
         });
      });

      it('writes Unicode text through the query builder', async () => {
         await client.insert([{ label: client.dialect.quoteString('漢字 ✓'), flag: client.dialect.literals.boolean(true) }])
            .schema('dbo').into(TABLE).run();
         const { rows } = await client.raw(`SELECT label, flag FROM dbo.${TABLE} WHERE label = N'漢字 ✓'`);
         expect(rows).toEqual([{ label: '漢字 ✓', flag: 1 }]);
      });

      it('pages table data with TOP and OFFSET ... FETCH', async () => {
         await client.raw(`DELETE FROM dbo.${TABLE}; INSERT INTO dbo.${TABLE} (label) VALUES (N'p1'), (N'p2'), (N'p3')`);
         const first = await client.select('label').schema('dbo').from(TABLE).orderBy({ id: 'ASC' }).limit(2).offset(0).run();
         const second = await client.select('label').schema('dbo').from(TABLE).limit(2).offset(2).run();
         expect(first.rows.map((r: { label: string }) => r.label)).toEqual(['p1', 'p2']);
         expect(second.rows).toHaveLength(1);
      });

      it('updates and deletes a single row with TOP', async () => {
         await client.update({ label: '= N\'same\'' }).schema('dbo').from(TABLE).limit(1).run();
         await client.delete(TABLE).schema('dbo').where({ label: '= N\'same\'' }).limit(1).run();
         const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM dbo.${TABLE}`);
         expect(rows[0].n).toBe(2);
      });

      it('reads the table columns', async () => {
         const columns = await client.getTableColumns({ schema: 'dbo', table: TABLE });
         const byName = Object.fromEntries(columns.map((c: { name: string }) => [c.name, c]));

         expect(byName.id).toMatchObject({ type: 'INT', autoIncrement: true, nullable: false });
         expect(byName.label).toMatchObject({ type: 'NVARCHAR', charLength: 50, default: 'N\'none\'' });
         expect(byName.amount).toMatchObject({ type: 'DECIMAL', numPrecision: 10, numScale: 2, nullable: true });
         expect(byName.flag).toMatchObject({ type: 'BIT', default: '0' });
         expect(byName.happened).toMatchObject({ type: 'DATETIME2', datePrecision: 7 });
         expect(byName.data).toMatchObject({ type: 'VARBINARY(MAX)', charLength: null });
         expect(byName.doubled).toMatchObject({ generated: '[amount]*(2)', default: null });
      });

      it('traces result columns back to their table and keys', async () => {
         const { fields } = await client.select('*').schema('dbo').from(TABLE).limit(1).run({ details: true, schema: 'dbo' });
         const id = fields.find((f: { name: string }) => f.name === 'id');
         expect(id).toMatchObject({ table: TABLE, orgTable: TABLE, schema: 'dbo', key: 'pri', autoIncrement: true });
      });

      it('keeps a transaction open across the queries of a tab until commit or rollback', async () => {
         const tab = { tabUid: 'it-tab', autocommit: false };
         await client.raw(`INSERT INTO dbo.${TABLE} (label) VALUES (N'tx')`, tab);
         const inside = await client.raw('SELECT @@TRANCOUNT AS n', tab);
         expect(inside.rows[0].n).toBe(1);
         await client.rollbackTab('it-tab');

         const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM dbo.${TABLE} WHERE label = N'tx'`);
         expect(rows[0].n).toBe(0);
      });

      it('cancels the query running in a tab', async () => {
         const running = client.raw('WAITFOR DELAY \'00:00:10\'; SELECT 1 AS x', { tabUid: 'it-cancel' });
         await new Promise(resolve => setTimeout(resolve, 300));
         await client.killTabQuery('it-cancel');
         await expect(running).rejects.toThrow(/cancel/i);
      });

      it('lists the server processes', async () => {
         const processes = await client.getProcesses();
         expect(processes.length).toBeGreaterThan(0);
         expect(processes[0]).toHaveProperty('id');
      });

      it('reads collations and server options', async () => {
         const collations = await client.getCollations();
         expect(collations.length).toBeGreaterThan(500);
         expect(collations.filter((c: { default: boolean }) => c.default)).toHaveLength(1);
         // UTF-8 collations: SQL Server 2019+
         await client.loadServerVersion();
         if (client.isServerVersionInRange({ minVersion: '15' }))
            expect(collations.map((c: { collation: string }) => c.collation)).toContain('Latin1_General_100_CI_AS_SC_UTF8');

         const { rows: variables } = await client.getVariables();
         expect(variables).toContainEqual(expect.objectContaining({ name: 'max server memory (MB)' }));
      });

      it('reads the server version', async () => {
         const version = await client.getVersion();
         expect(version.name).toMatch(/SQL Server/);
         expect(version.number).toMatch(/^\d+\./);
         // On-premise: the features follow number
         expect(version.featuresVersion).toBeUndefined();
      });

      describe('table DDL', () => {
         const ALTERED = 'it_mssql_alter';
         const RENAMED = 'it_mssql_renamed';
         const noChanges = () => ({ additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] });
         const field = (props: Record<string, unknown>) => ({
            schema: 'dbo',
            table: ALTERED,
            alias: props.name,
            tableAlias: ALTERED,
            orgTable: ALTERED,
            orgName: props.name,
            nullable: false,
            unsigned: false,
            zerofill: false,
            default: null as string,
            numScale: null as number,
            ...props
         });
         const columns = async (table = ALTERED) => Object.fromEntries(
            (await client.getTableColumns({ schema: 'dbo', table })).map((c: { name: string }) => [c.name, c])
         );
         const alter = async (changes: Record<string, unknown>) => {
            const current = Object.values(await columns()) as Record<string, unknown>[];
            await client.alterTable({
               schema: 'dbo',
               table: ALTERED,
               tableStructure: { name: ALTERED, fields: [], foreigns: [], indexes: [] },
               additions: [],
               changes: [],
               deletions: [],
               indexChanges: noChanges(),
               foreignChanges: noChanges(),
               checkChanges: noChanges(),
               options: {},
               ...changes,
               // Changes start from the columns as read, like the table props tab
               ...(changes.changes ? { changes: (changes.changes as Record<string, unknown>[]).map(c => ({ ...current.find(f => f.name === c.orgName), ...c })) } : {})
            });
         };

         beforeAll(async () => {
            for (const table of [RENAMED, ALTERED, `${ALTERED}_copy`])
               await client.raw(`DROP TABLE IF EXISTS dbo.${table}`);
         });

         afterAll(async () => {
            for (const table of [RENAMED, ALTERED, `${ALTERED}_copy`])
               await client.raw(`DROP TABLE IF EXISTS dbo.${table}`).catch((): null => null);
         });

         it('creates a table with keys, defaults, checks, indexes and comments', async () => {
            await client.createTable({
               schema: 'dbo',
               fields: [
                  field({ name: 'id', type: 'INT', autoIncrement: true }),
                  field({ name: 'code', type: 'NVARCHAR', charLength: 20, comment: 'Product code' }),
                  field({ name: 'price', type: 'DECIMAL', numLength: 10, numScale: 2, default: '0' }),
                  field({ name: 'notes', type: 'NVARCHAR(MAX)', nullable: true }),
                  field({ name: 'created', type: 'DATETIME2', datePrecision: 3, default: 'SYSDATETIME()' })
               ],
               indexes: [
                  { name: 'PRIMARY', type: 'PRIMARY', fields: ['id'] },
                  { name: 'it_alter_code_uq', type: 'UNIQUE', fields: ['code'] },
                  { name: 'it_alter_price_idx', type: 'INDEX', fields: ['price'] }
               ],
               foreigns: [],
               checks: [{ name: 'it_alter_price_chk', clause: 'price >= 0' }],
               options: { name: ALTERED, comment: 'Altered table' }
            });
            await client.raw(`INSERT INTO dbo.${ALTERED} (code, price) VALUES (N'a', 5)`);

            const cols = await columns();
            expect(cols.id).toMatchObject({ autoIncrement: true });
            expect(cols.code).toMatchObject({ type: 'NVARCHAR', charLength: 20, comment: 'Product code' });
            expect(cols.price).toMatchObject({ type: 'DECIMAL', numPrecision: 10, numScale: 2, default: '0' });
            expect(cols.notes).toMatchObject({ type: 'NVARCHAR(MAX)', nullable: true });
            expect(cols.created).toMatchObject({ type: 'DATETIME2', datePrecision: 3, default: 'sysdatetime()' });

            const indexes = await client.getTableIndexes({ schema: 'dbo', table: ALTERED });
            expect(indexes.map((i: { name: string; type: string }) => [i.name, i.type])).toEqual([
               ['it_alter_code_uq', 'UNIQUE'], ['it_alter_price_idx', 'INDEX'], [`PK_${ALTERED}`, 'PRIMARY']
            ]);
            expect(await client.getTableChecks({ schema: 'dbo', table: ALTERED })).toEqual([{ name: 'it_alter_price_chk', clause: '[price]>=(0)' }]);
         });

         it('keeps kind, order and included columns of an index changed as the table designer does', async () => {
            const table = 'it_index_kinds';
            await client.raw(`DROP TABLE IF EXISTS dbo.${table}`);
            await client.raw(`CREATE TABLE dbo.${table} (id int CONSTRAINT it_kinds_pk PRIMARY KEY NONCLUSTERED, a int, b int, c int)`);
            await client.raw(`CREATE CLUSTERED INDEX it_kinds_a ON dbo.${table} (a DESC, b)`);
            await client.raw(`CREATE UNIQUE INDEX it_kinds_b ON dbo.${table} (b, id DESC) INCLUDE (c, a)`);

            const read = () => client.getTableIndexes({ schema: 'dbo', table });
            const before = await read();
            expect(before).toEqual([
               { name: 'it_kinds_a', column: 'a', type: 'INDEX', indexType: 'CLUSTERED', descending: true },
               { name: 'it_kinds_a', column: 'b', type: 'INDEX', indexType: 'CLUSTERED' },
               { name: 'it_kinds_b', column: 'b', type: 'UNIQUE', indexType: 'NONCLUSTERED', include: ['c', 'a'] },
               { name: 'it_kinds_b', column: 'id', type: 'UNIQUE', indexType: 'NONCLUSTERED', include: ['c', 'a'], descending: true },
               { name: 'it_kinds_pk', column: 'id', type: 'PRIMARY', indexType: 'NONCLUSTERED' }
            ]);
            const none = { additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] };
            await client.alterTable({
               schema: 'dbo',
               table,
               ...none,
               tableStructure: { name: table, fields: [], foreigns: [], indexes: [] },
               indexChanges: { ...none, changes: groupTableIndexes(before).map(index => ({ ...index, oldName: index.name, oldType: index.type })) },
               foreignChanges: none,
               checkChanges: none,
               options: {}
            });
            expect(await read()).toEqual(before);
            await client.raw(`DROP TABLE dbo.${table}`);
         });

         it('reads only the key of an index of a partitioned table, not the column that divides it', async () => {
            const drop = 'DROP TABLE IF EXISTS dbo.it_parts; IF EXISTS (SELECT 1 FROM sys.partition_schemes WHERE name = N\'it_ps\') DROP PARTITION SCHEME it_ps; ' +
               'IF EXISTS (SELECT 1 FROM sys.partition_functions WHERE name = N\'it_pf\') DROP PARTITION FUNCTION it_pf';
            await client.raw(drop);
            await client.raw('CREATE PARTITION FUNCTION it_pf (int) AS RANGE LEFT FOR VALUES (10)');
            await client.raw('CREATE PARTITION SCHEME it_ps AS PARTITION it_pf ALL TO ([PRIMARY])');
            await client.raw('CREATE TABLE dbo.it_parts (a int, part int) ON it_ps (part)');
            await client.raw('CREATE INDEX it_parts_a ON dbo.it_parts (a)');
            const indexes = await client.getTableIndexes({ schema: 'dbo', table: 'it_parts' });
            await client.raw(drop);
            expect(indexes).toEqual([{ name: 'it_parts_a', column: 'a', type: 'INDEX', indexType: 'NONCLUSTERED' }]);
         });

         it('changes the type and default of a column used by an index, dropping and recreating them', async () => {
            await alter({
               changes: [{ orgName: 'price', name: 'price', type: 'DECIMAL', numLength: 12, numScale: 3, default: '1' }],
               indexChanges: {
                  additions: [],
                  changes: [{ name: 'it_alter_price_idx', type: 'INDEX', fields: ['price'], oldName: 'it_alter_price_idx', oldType: 'INDEX' }],
                  deletions: []
               },
               checkChanges: {
                  additions: [],
                  changes: [{ name: 'it_alter_price_chk', clause: 'price >= 0', oldName: 'it_alter_price_chk' }],
                  deletions: []
               }
            });
            expect((await columns()).price).toMatchObject({ numPrecision: 12, numScale: 3, default: '1' });
         });

         it('only changes the comment of an indexed column without altering it', async () => {
            await alter({ changes: [{ orgName: 'code', name: 'code', comment: 'New comment' }] });
            expect((await columns()).code).toMatchObject({ comment: 'New comment', charLength: 20 });
         });

         it('renames a column, adds and drops columns with defaults', async () => {
            await alter({
               additions: [field({ name: 'stock', type: 'INT', default: '0' })],
               changes: [{ orgName: 'notes', name: 'description' }],
               deletions: [field({ name: 'created', type: 'DATETIME2' })]
            });
            const cols = await columns();
            expect(Object.keys(cols)).toEqual(['id', 'code', 'price', 'description', 'stock']);
            expect(cols.stock).toMatchObject({ default: '0' });
         });

         it('refuses to add IDENTITY to an existing column', async () => {
            await expect(alter({ changes: [{ orgName: 'stock', name: 'stock', autoIncrement: true }] })).rejects.toThrow(/IDENTITY/);
         });

         it('builds the DDL of the table', async () => {
            const ddl = await client.getTableDll({ schema: 'dbo', table: ALTERED });
            expect(ddl).toContain(`CREATE TABLE [dbo].[${ALTERED}]`);
            expect(ddl).toContain('[id] INT IDENTITY(1,1) NOT NULL');
            expect(ddl).toContain('CONSTRAINT [it_alter_price_chk] CHECK ([price]>=(0))');

            // It runs as it is (under another name)
            await client.raw(`EXEC sp_rename N'dbo.${ALTERED}', N'${ALTERED}_old'`);
            try {
               await client.raw(`EXEC sp_rename N'dbo.PK_${ALTERED}', N'PK_old', N'OBJECT'`);
               await client.raw('EXEC sp_rename N\'dbo.it_alter_code_uq\', N\'old_code_uq\', N\'OBJECT\'');
               await client.raw('EXEC sp_rename N\'dbo.it_alter_price_chk\', N\'old_price_chk\', N\'OBJECT\'');
               await client.raw(`EXEC sp_rename N'dbo.DF_${ALTERED}_price', N'old_df_price', N'OBJECT'`);
               await client.raw(`EXEC sp_rename N'dbo.DF_${ALTERED}_stock', N'old_df_stock', N'OBJECT'`);
               await client.raw(ddl);
               expect(Object.keys(await columns())).toEqual(['id', 'code', 'price', 'description', 'stock']);
               await client.raw(`DROP TABLE dbo.${ALTERED}`);
            }
            finally {
               await client.raw(`EXEC sp_rename N'dbo.${ALTERED}_old', N'${ALTERED}'`);
            }
         });

         it('duplicates and renames the table', async () => {
            await client.duplicateTable({ schema: 'dbo', table: ALTERED });
            expect(Object.keys(await columns(`${ALTERED}_copy`))).toEqual(['id', 'code', 'price', 'description', 'stock']);

            await alter({ options: { name: RENAMED, comment: '' } });
            const structure = await client.getStructure(new Set(['dbo']));
            const renamed = structure.find((s: { name: string }) => s.name === 'dbo').tables.find((t: { name: string }) => t.name === RENAMED);
            expect(renamed).toMatchObject({ comment: '' });
         });
      });

      describe('modules', () => {
         const S = 'dbo';
         const drop = async () => {
            for (const sql of [
               'DROP VIEW IF EXISTS dbo.it_mod_view', 'DROP VIEW IF EXISTS dbo.it_mod_view2',
               'DROP PROCEDURE IF EXISTS dbo.it_mod_proc', 'DROP PROCEDURE IF EXISTS dbo.it_mod_proc2',
               'DROP FUNCTION IF EXISTS dbo.it_mod_scalar', 'DROP FUNCTION IF EXISTS dbo.it_mod_inline', 'DROP FUNCTION IF EXISTS dbo.it_mod_multi',
               'DROP TRIGGER IF EXISTS dbo.it_mod_trg', 'DROP TRIGGER IF EXISTS dbo.it_mod_trg2'
            ]) await client.raw(sql).catch((): null => null);
         };

         beforeAll(drop);
         afterAll(drop);

         it('creates, alters and renames a view', async () => {
            const view = { schema: S, name: 'it_mod_view', algorithm: '', definer: '', security: '', updateOption: '', sql: `SELECT id FROM dbo.${TABLE}` };
            await client.createView(view);
            await client.alterView({ view: { ...view, oldName: 'it_mod_view', sql: `SELECT id, label FROM dbo.${TABLE}` } });
            expect((await client.getViewInformations({ schema: S, view: 'it_mod_view' })).sql).toBe(`SELECT id, label FROM dbo.${TABLE}`);

            await client.alterView({ view: { ...view, name: 'it_mod_view2', oldName: 'it_mod_view' } });
            expect((await client.getViewInformations({ schema: S, view: 'it_mod_view2' })).sql).toBe(`SELECT id FROM dbo.${TABLE}`);
            expect((await client.raw('SELECT OBJECT_ID(N\'dbo.it_mod_view\') AS id')).rows[0].id).toBeNull();
         });

         it('creates, reads back and alters a procedure with output parameters and a comment', async () => {
            const routine = {
               schema: S,
               name: 'it_mod_proc',
               definer: '',
               deterministic: false,
               dataAccess: '',
               security: '',
               comment: 'Doubles a value',
               parameters: [
                  { _antares_id: '1', name: 'value', type: 'DECIMAL', length: '10,2', context: 'IN' },
                  { _antares_id: '2', name: 'result', type: 'NVARCHAR', length: '50', context: 'OUT' }
               ],
               sql: 'BEGIN\n   SET @result = CAST(@value * 2 AS NVARCHAR(50));\nEND'
            };
            await client.createRoutine(routine);

            const info = await client.getRoutineInformations({ schema: S, routine: 'it_mod_proc' });
            expect(info).toMatchObject({ name: 'it_mod_proc', comment: 'Doubles a value', sql: routine.sql });
            expect(info.parameters.map((p: Record<string, unknown>) => [p.name, p.type, p.length, p.context])).toEqual([
               ['value', 'DECIMAL', '10,2', 'IN'],
               ['result', 'NVARCHAR', '50', 'OUT']
            ]);

            const { rows } = await client.raw('DECLARE @r NVARCHAR(50); EXEC dbo.it_mod_proc 2.5, @r OUTPUT; SELECT @r AS r');
            expect(rows[0].r).toBe('5.00');

            await client.alterRoutine({ routine: { ...info, schema: S, name: 'it_mod_proc2', oldName: 'it_mod_proc', comment: '' } });
            const renamed = await client.getRoutineInformations({ schema: S, routine: 'it_mod_proc2' });
            expect(renamed.comment).toBe('');
            expect(renamed.parameters).toHaveLength(2);
         });

         it('creates and alters scalar, inline and multi-statement functions', async () => {
            const base = { schema: S, definer: '', deterministic: false, dataAccess: '', security: '', comment: '' };
            await client.createFunction({
               ...base,
               name: 'it_mod_scalar',
               parameters: [{ _antares_id: '1', name: 'a', type: 'INT', length: '', context: 'IN' }],
               returns: 'DECIMAL',
               returnsLength: '10,2',
               sql: 'BEGIN\n   RETURN @a * 1.5;\nEND'
            });
            await client.createFunction({ ...base, name: 'it_mod_inline', parameters: [], returns: 'TABLE', returnsLength: '', sql: `RETURN (SELECT id FROM dbo.${TABLE})` });
            await client.createFunction({
               ...base,
               name: 'it_mod_multi',
               parameters: [],
               returns: 'TABLE',
               returnsLength: '',
               sql: '@t TABLE (n INT)\nAS\nBEGIN\n   INSERT INTO @t VALUES (1), (2);\n   RETURN;\nEND'
            });

            const scalar = await client.getFunctionInformations({ schema: S, func: 'it_mod_scalar' });
            expect(scalar).toMatchObject({ returns: 'DECIMAL', returnsLength: '10,2', sql: 'BEGIN\n   RETURN @a * 1.5;\nEND' });
            expect(scalar.parameters[0]).toMatchObject({ name: 'a', type: 'INT' });
            // DECIMAL(10,2): with its scale, as SQL Server shows it
            expect((await client.raw('SELECT dbo.it_mod_scalar(2) AS v')).rows[0].v).toBe('3.00');

            const inline = await client.getFunctionInformations({ schema: S, func: 'it_mod_inline' });
            expect(inline).toMatchObject({ returns: 'TABLE', sql: `RETURN (SELECT id FROM dbo.${TABLE})` });

            const multi = await client.getFunctionInformations({ schema: S, func: 'it_mod_multi' });
            expect(multi).toMatchObject({ returns: 'TABLE', sql: '@t TABLE (n INT)\nAS\nBEGIN\n   INSERT INTO @t VALUES (1), (2);\n   RETURN;\nEND' });

            // Read back and saved again as they are
            await client.alterFunction({ func: { ...multi, schema: S, oldName: 'it_mod_multi' } });
            expect((await client.raw('SELECT COUNT(*) AS n FROM dbo.it_mod_multi()')).rows[0].n).toBe(2);
            await client.alterFunction({ func: { ...scalar, schema: S, oldName: 'it_mod_scalar', sql: 'BEGIN\n   RETURN @a * 2;\nEND' } });
            expect((await client.raw('SELECT dbo.it_mod_scalar(2) AS v')).rows[0].v).toBe('4.00');
         });

         it('creates, alters, disables and renames a trigger', async () => {
            const trigger = { schema: S, name: 'it_mod_trg', table: TABLE, activation: 'AFTER', event: ['INSERT', 'UPDATE'], sql: 'BEGIN\n   SET NOCOUNT ON;\nEND' };
            await client.createTrigger(trigger);
            let info = await client.getTriggerInformations({ schema: S, trigger: 'it_mod_trg' });
            expect(info).toMatchObject({ table: TABLE, activation: 'AFTER', event: ['INSERT', 'UPDATE'], sql: trigger.sql, enabled: true });

            await client.alterTrigger({ trigger: { ...trigger, oldName: 'it_mod_trg', activation: 'INSTEAD OF', event: ['DELETE'] } });
            info = await client.getTriggerInformations({ schema: S, trigger: 'it_mod_trg' });
            expect(info).toMatchObject({ activation: 'INSTEAD OF', event: ['DELETE'] });

            await client.disableTrigger({ schema: S, trigger: 'it_mod_trg' });
            expect((await client.getTriggerInformations({ schema: S, trigger: 'it_mod_trg' })).enabled).toBe(false);
            await client.enableTrigger({ schema: S, trigger: 'it_mod_trg' });

            await client.alterTrigger({ trigger: { ...trigger, name: 'it_mod_trg2', oldName: 'it_mod_trg' } });
            const structure = await client.getStructure(new Set([S]));
            const names = structure.find((s: { name: string }) => s.name === S).triggers.map((t: { name: string }) => t.name);
            expect(names).toContain('it_mod_trg2');
            expect(names).not.toContain('it_mod_trg');
         });
      });

      describe('export and import', () => {
         const SRC = 'it_export_src';
         const file = path.join(os.tmpdir(), `antares-it-dump-mssql-${process.pid}.sql`);

         /** Drops every object of the schema, then the schema */
         const dropSchema = async () => {
            await client.raw(`
               DECLARE @sql nvarchar(max) = N'';
               SELECT @sql += N'ALTER TABLE ' + QUOTENAME(SCHEMA_NAME(t.schema_id)) + N'.' + QUOTENAME(t.name) + N' DROP CONSTRAINT ' + QUOTENAME(f.name) + N';'
               FROM sys.foreign_keys f JOIN sys.tables t ON t.object_id = f.parent_object_id WHERE t.schema_id = SCHEMA_ID(N'${SRC}');
               SELECT @sql += N'DROP ' + CASE o.type WHEN 'V' THEN N'VIEW' WHEN 'P' THEN N'PROCEDURE' WHEN 'U' THEN N'TABLE' ELSE N'FUNCTION' END
                  + N' ' + QUOTENAME(SCHEMA_NAME(o.schema_id)) + N'.' + QUOTENAME(o.name) + N';'
               FROM sys.objects o WHERE o.schema_id = SCHEMA_ID(N'${SRC}') AND o.type IN ('V', 'P', 'U', 'FN', 'IF', 'TF');
               EXEC (@sql);
               DROP SCHEMA IF EXISTS ${SRC};
            `);
         };

         const checks = [
            `SELECT id, label, amount, big, CONVERT(varchar(64), money_value, 2) AS money_value, ratio, happened, offset_value, day, guid, bin, CAST(place AS nvarchar(100)) AS place, doubled, flag FROM ${SRC}.items ORDER BY id`,
            `SELECT * FROM ${SRC}.parts ORDER BY item_id, part_no`,
            `SELECT * FROM ${SRC}.cheap ORDER BY id`,
            `SELECT ${SRC}.twice(21) AS twice`,
            // Default constraints get system generated names: their definitions are compared
            `SELECT name, type_desc FROM sys.objects WHERE schema_id = SCHEMA_ID(N'${SRC}') AND type NOT IN ('S', 'IT', 'D') ORDER BY name`,
            `SELECT c.name, dc.definition FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.schema_id = SCHEMA_ID(N'${SRC}') ORDER BY c.name`,
            `SELECT name, definition FROM sys.check_constraints WHERE schema_id = SCHEMA_ID(N'${SRC}') ORDER BY name`,
            `SELECT i.name, i.is_unique, i.filter_definition FROM sys.indexes i JOIN sys.tables t ON t.object_id = i.object_id WHERE t.schema_id = SCHEMA_ID(N'${SRC}') AND i.type > 0 ORDER BY i.name`
         ];
         const runChecks = async () => {
            const results = [];
            for (const sql of checks) results.push(JSON.parse(JSON.stringify((await client.raw(sql)).rows)));
            return results;
         };

         afterAll(async () => {
            await dropSchema().catch((): null => null);
            fs.rmSync(file, { force: true });
         });

         it('dumps a schema and imports it back', async () => {
            await dropSchema();
            for (const statement of [
               `CREATE SCHEMA ${SRC}`,
               `CREATE TABLE ${SRC}.items (
                  id INT IDENTITY(10, 5) PRIMARY KEY,
                  label NVARCHAR(100) NOT NULL DEFAULT (N'none'),
                  amount DECIMAL(38, 10) NULL,
                  big BIGINT NULL,
                  money_value MONEY NULL,
                  ratio FLOAT NULL,
                  happened DATETIME2(7) NULL,
                  offset_value DATETIMEOFFSET(3) NULL,
                  day DATE NULL,
                  guid UNIQUEIDENTIFIER NULL,
                  bin VARBINARY(MAX) NULL,
                  place GEOGRAPHY NULL,
                  version ROWVERSION,
                  doubled AS (amount * 2),
                  flag BIT NOT NULL DEFAULT ((0)),
                  CONSTRAINT items_amount_chk CHECK (amount >= 0)
               )`,
               `CREATE UNIQUE INDEX items_label_uq ON ${SRC}.items (label) WHERE label <> N'none'`,
               `CREATE TABLE ${SRC}.parts (item_id INT NOT NULL REFERENCES ${SRC}.items (id) ON DELETE CASCADE, part_no INT NOT NULL, note NVARCHAR(MAX) NULL, PRIMARY KEY (item_id, part_no))`,
               `INSERT INTO ${SRC}.items (label, amount, big, money_value, ratio, happened, offset_value, day, guid, bin, place, flag) VALUES
                  (N'漢字 it''s "x" ✓', 1234567890123456789012345678.0123456789, 9223372036854775807, 922337203685477.5807, 0.1,
                   '2024-02-29 23:59:58.1234567', '2024-01-01 10:00:00.5 +02:00', '0001-01-01', NEWID(), 0x00FF10,
                   geography::Point(45.5, 9.2, 4326), 1),
                  (N'none', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0x, NULL, 0)`,
               `INSERT INTO ${SRC}.parts VALUES (10, 1, N'line\nbreak'), (10, 2, NULL)`,
               `CREATE VIEW ${SRC}.cheap AS SELECT id, label FROM ${SRC}.items WHERE amount IS NULL`,
               `CREATE FUNCTION ${SRC}.twice (@x INT) RETURNS INT AS BEGIN RETURN @x * 2; END`,
               `CREATE PROCEDURE ${SRC}.touch AS BEGIN SET NOCOUNT ON; UPDATE ${SRC}.items SET flag = flag; END`,
               `CREATE TRIGGER ${SRC}.items_trg ON ${SRC}.items AFTER INSERT AS BEGIN SET NOCOUNT ON; END`
            ]) await client.raw(statement, { split: false });

            // SQL Server 2025 types (JSON, VECTOR)
            await client.loadServerVersion();
            if (client.isServerVersionInRange({ minVersion: '17' })) {
               await client.raw(`CREATE TABLE ${SRC}.docs (id INT PRIMARY KEY, doc JSON NULL, v VECTOR(3) NULL)`);
               await client.raw(`INSERT INTO ${SRC}.docs VALUES (1, N'{"a": [1, "x"]}', '[1, 2.5, 3]'), (2, NULL, NULL)`);
               checks.push(`SELECT id, CAST(doc AS nvarchar(max)) AS doc, CAST(v AS nvarchar(max)) AS v FROM ${SRC}.docs ORDER BY id`);
            }

            const expected = await runChecks();

            const structure = await client.getStructure(new Set([SRC]));
            const tables = structure.find((s: { name: string }) => s.name === SRC).tables
               .filter((t: { type: string }) => t.type === 'table')
               .map((t: { name: string }) => ({ table: t.name, includeStructure: true, includeContent: true, includeDropStatement: true }));
            const exporter = getEngine('mssql').createExporter(client, tables, {
               schema: SRC,
               tables,
               includes: { functions: true, views: true, triggers: true, routines: true },
               outputFormat: 'sql',
               outputFile: file,
               sqlInsertAfter: 5000,
               sqlInsertDivider: 'rows'
            });
            await new Promise<void>((resolve, reject) => {
               exporter.once('end', () => resolve());
               exporter.once('error', reject);
               exporter.run().catch((): null => null);
            });

            await dropSchema();

            // Import with a client configured like the import worker does
            const importClient = createClient({ client: 'mssql', params: { ...await client.getDbConfig(), schema: SRC }, poolSize: 1 });
            const importer = await getEngine('mssql').createImporter(importClient, { uid: 'it', destination: 'file', schema: SRC, type: 'mssql', file });
            const errors: string[] = [];
            importer.on('query-error', (err: { message: string; sql: string }) => errors.push(`${err.message}\n${err.sql}`));
            await new Promise<void>((resolve, reject) => {
               importer.once('end', () => resolve());
               importer.once('error', reject);
               importer.run();
            });
            await importClient.destroy();

            expect(errors).toEqual([]);
            expect(await runChecks()).toEqual(expected);

            // Identity continues after the imported values, the procedure runs
            await client.raw(`INSERT INTO ${SRC}.items (label) VALUES (N'after')`);
            expect((await client.raw(`SELECT MAX(id) AS id FROM ${SRC}.items`)).rows[0].id).toBe(20);
            await client.raw(`EXEC ${SRC}.touch`);

            // Running the dump again replaces the objects
            const again = await getEngine('mssql').createImporter(createClient({ client: 'mssql', params: await client.getDbConfig(), poolSize: 1 }), { uid: 'it', destination: 'file', schema: SRC, type: 'mssql', file });
            const againErrors: string[] = [];
            again.on('query-error', (err: { message: string }) => againErrors.push(err.message));
            await new Promise<void>(resolve => {
               again.once('end', () => resolve());
               again.run();
            });
            expect(againErrors).toEqual([]);
         }, 60000);
      });

      describe('AdventureWorksLT sample', () => {
         it('lists schemas and the objects of the requested ones', async ({ skip }) => {
            if (!samples) skip();
            const structure = await samples.getStructure(new Set(['SalesLT', 'dbo']));
            const salesLT = structure.find((s: { name: string }) => s.name === 'SalesLT');
            const dbo = structure.find((s: { name: string }) => s.name === 'dbo');

            expect(structure.map((s: { name: string }) => s.name)).not.toContain('db_owner');
            expect(salesLT.tables.filter((t: { type: string }) => t.type === 'table')).toHaveLength(10);
            expect(salesLT.tables.filter((t: { type: string }) => t.type === 'view')).toHaveLength(3);
            expect(salesLT.triggers).toHaveLength(2);
            expect(dbo.procedures).toHaveLength(2);
            expect(dbo.functions).toHaveLength(3);
            expect(salesLT.tables.find((t: { name: string }) => t.name === 'Product').rows).toBe(295);
         });

         it('reads indexes, foreign keys and checks', async ({ skip }) => {
            if (!samples) skip();
            const ref = { schema: 'SalesLT', table: 'SalesOrderDetail' };
            const indexes = await samples.getTableIndexes(ref);
            const keys = await samples.getKeyUsage(ref);
            const checks = await samples.getTableChecks(ref);

            const primary = indexes.filter((i: { type: string }) => i.type === 'PRIMARY').map((i: { column: string }) => i.column);
            expect(primary).toEqual(['SalesOrderID', 'SalesOrderDetailID']);
            expect(keys).toContainEqual(expect.objectContaining({ field: 'ProductID', refSchema: 'SalesLT', refTable: 'Product', refField: 'ProductID', onDelete: 'NO ACTION' }));
            expect(keys).toContainEqual(expect.objectContaining({ field: 'SalesOrderID', refTable: 'SalesOrderHeader', onDelete: 'CASCADE' }));
            expect(checks.length).toBeGreaterThan(0);
            expect(checks[0].clause).not.toMatch(/^\(/);
         });

         it('reads view and trigger definitions', async ({ skip }) => {
            if (!samples) skip();
            const view = await samples.getViewInformations({ schema: 'SalesLT', view: 'vProductAndDescription' });
            // The body keeps its comments
            expect(view.sql).toMatch(/^-- View [^\n]*\r?\nSELECT/i);

            const structure = await samples.getStructure(new Set(['SalesLT']));
            const trigger = structure.find((s: { name: string }) => s.name === 'SalesLT').triggers[0];
            const info = await samples.getTriggerInformations({ schema: 'SalesLT', trigger: trigger.name });
            expect(info).toMatchObject({ table: trigger.table, activation: 'AFTER' });
            expect(info.event.length).toBeGreaterThan(0);
            expect(info.sql).not.toMatch(/^CREATE/i);
         });

         it('reads the rows of a table with binary and money columns', async ({ skip }) => {
            if (!samples) skip();
            const { rows, fields } = await samples.select('*').schema('SalesLT').from('Product').limit(2).run({ details: true, schema: 'SalesLT' });
            expect(rows).toHaveLength(2);
            expect(Buffer.isBuffer(rows[0].ThumbNailPhoto)).toBe(true);
            expect(rows[0].ListPrice).toMatch(/^\d+\.\d{4}$/); // MONEY: 4 decimals, as SQL Server shows it
            expect(fields.find((f: { name: string }) => f.name === 'ProductID').key).toBe('pri');
         });
      });
   });
}
