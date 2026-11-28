/**
 * SQL Server specific behavior: batches split on GO, several result sets per batch, date/time values,
 * result columns traced back to their tables, query tab transactions and query cancellation.
 * Introspection is checked on the AdventureWorksLT sample when it is loaded (npm run test:db:samples).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
            offset: '2024-01-01 08:00:00.5000000 +00:00'
         });
      });

      it('writes Unicode text through the query builder', async () => {
         await client.insert([{ label: client.dialect.quoteString('漢字 ✓'), flag: client.dialect.booleanLiteral(true) }])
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

      it('reads the server version', async () => {
         const version = await client.getVersion();
         expect(version.name).toMatch(/SQL Server/);
         expect(version.number).toMatch(/^\d+\./);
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
            expect(typeof rows[0].ListPrice).toBe('number');
            expect(fields.find((f: { name: string }) => f.name === 'ProductID').key).toBe('pri');
         });
      });
   });
}
