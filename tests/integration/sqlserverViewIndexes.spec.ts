/** SQL Server drops the indexes of a view whenever it changes: saving it creates them again, or changes nothing */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getEngine } from '../helpers/loadedEngines';
import { copy } from './helpers/copy';
import { getTestEngines } from './helpers/engines';
import { migrate, read } from './helpers/migrate';
import { openPlace, Place } from './helpers/places';

interface IndexRow {
   name: string;
   space: string;
   compression: string;
}

const SCHEMA = 'it_view_indexes';
const QUERY = `SELECT id, n, t, d FROM ${SCHEMA}.t`;

for (const engine of getTestEngines().filter(({ name }) => name === 'mssql')) {
   describe.sequential('mssql indexes of the views', () => {
      let place: Place;
      const run = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;
      const save = async (changes: object = {}) => place.client.alterView({ view: { ...await place.client.getViewInformations({ schema: SCHEMA, view: 'v' }), ...changes, schema: SCHEMA, oldName: 'v' } });
      const exists = async (name: string) => (await run(`SELECT OBJECT_ID('${SCHEMA}.${name}') AS id`))[0].id !== null;
      const indexes = (view = 'v', schema = SCHEMA): Promise<IndexRow[]> => run(`
         SELECT i.name, i.type_desc, CAST(i.is_unique AS INT) AS is_unique, CAST(i.is_disabled AS INT) AS is_disabled, CAST(i.is_padded AS INT) AS is_padded, i.fill_factor,
            CAST(i.ignore_dup_key AS INT) AS ignore_dup_key, CAST(i.allow_row_locks AS INT) AS row_locks, CAST(i.allow_page_locks AS INT) AS page_locks, CAST(s.no_recompute AS INT) AS no_recompute,
            (SELECT STRING_AGG(CONCAT(c.name, ':', ic.key_ordinal, ':', ic.is_descending_key, ':', ic.is_included_column), ',') WITHIN GROUP (ORDER BY ic.index_column_id)
               FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id) AS columns,
            (SELECT STRING_AGG(CONCAT(p.partition_number, p.data_compression_desc), ',') WITHIN GROUP (ORDER BY p.partition_number) FROM sys.partitions p WHERE p.object_id = i.object_id AND p.index_id = i.index_id) AS compression,
            (SELECT name FROM sys.data_spaces d WHERE d.data_space_id = i.data_space_id) AS space,
            (SELECT CAST(value AS NVARCHAR(99)) FROM sys.extended_properties e WHERE e.class = 7 AND e.major_id = i.object_id AND e.minor_id = i.index_id) AS comment
         FROM sys.indexes i LEFT JOIN sys.stats s ON s.object_id = i.object_id AND s.stats_id = i.index_id WHERE i.object_id = OBJECT_ID('${schema}.${view}') ORDER BY i.index_id`);
      /** Partitions and filegroups are of the database: the indexes of the tables leave them out too */
      const withoutSpaces = (rows: IndexRow[]) => rows.map(row => row.name === 'ix_part' ? { ...row, space: 'PRIMARY', compression: '1NONE' } : row);
      const dropPartitions = async () => {
         await run('IF EXISTS (SELECT 1 FROM sys.partition_schemes WHERE name = \'it_ps\') DROP PARTITION SCHEME it_ps');
         await run('IF EXISTS (SELECT 1 FROM sys.partition_functions WHERE name = \'it_pf\') DROP PARTITION FUNCTION it_pf');
      };

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
         await dropPartitions();
         await run('CREATE PARTITION FUNCTION it_pf (INT) AS RANGE LEFT FOR VALUES (10)');
         await run('CREATE PARTITION SCHEME it_ps AS PARTITION it_pf ALL TO ([PRIMARY])');
         await run(`CREATE TABLE ${SCHEMA}.t (id INT NOT NULL PRIMARY KEY, n INT NOT NULL, t NVARCHAR(20), d DATE)`);
         await run(`INSERT INTO ${SCHEMA}.t VALUES (1, 1, N'a', '2020-01-01'), (20, 2, N'b', NULL)`);
      });
      beforeEach(async () => {
         await run(`DROP VIEW IF EXISTS ${SCHEMA}.v, ${SCHEMA}.[w]]x]`);
         await run(`CREATE VIEW ${SCHEMA}.v WITH SCHEMABINDING AS ${QUERY}`);
         await run(`CREATE UNIQUE CLUSTERED INDEX [the]]key] ON ${SCHEMA}.v (id DESC, n) WITH (FILLFACTOR = 80, PAD_INDEX = ON, DATA_COMPRESSION = PAGE)`);
         await run(`CREATE INDEX ix_t ON ${SCHEMA}.v (t, d DESC) INCLUDE (n) WITH (ALLOW_PAGE_LOCKS = OFF, STATISTICS_NORECOMPUTE = ON)`);
         await run(`CREATE UNIQUE INDEX ix_part ON ${SCHEMA}.v (n, id) WITH (IGNORE_DUP_KEY = OFF, DATA_COMPRESSION = ROW ON PARTITIONS (2)) ON it_ps (id)`);
         await run(`CREATE NONCLUSTERED COLUMNSTORE INDEX ix_cs ON ${SCHEMA}.v (n, t)`);
         await run(`CREATE INDEX ix_off ON ${SCHEMA}.v (d)`);
         await run(`ALTER INDEX ix_off ON ${SCHEMA}.v DISABLE`);
         await run(`EXEC sys.sp_addextendedproperty N'MS_Description', N'it''s the key', 'SCHEMA', '${SCHEMA}', 'VIEW', 'v', 'INDEX', 'the]key'`);
      });
      afterAll(async () => {
         await place?.close();
         const client = await engine.connect();
         for (const sql of ['DROP PARTITION SCHEME it_ps', 'DROP PARTITION FUNCTION it_pf']) await client.raw(sql);
         await client.destroy();
      });

      it('are all there, as they were, after a change', async () => {
         const before = await indexes();
         expect(before).toHaveLength(5);
         await save({ sql: `${QUERY} WHERE id > 1` });
         expect(await indexes()).toEqual(before);
         expect(await run(`SELECT id FROM ${SCHEMA}.v WITH (NOEXPAND)`)).toEqual([{ id: 20 }]);
      });

      it('go with the view when its name changes', async () => {
         const before = await indexes();
         await save({ name: 'w]x' });
         expect(await indexes('[w]]x]')).toEqual(before);
         expect(await exists('v')).toBe(false);
      });

      it('are in a copy', async () => {
         const target = await openPlace(engine, 'it_view_indexes_dst');
         try {
            await target.reset();
            const warnings = [{ code: 'schemaInCode', name: 'v', schema: SCHEMA }];
            expect(await copy(place, target)).toEqual({ type: 'end', error: undefined, warnings });
            expect(await indexes('v', target.schema)).toEqual(withoutSpaces(await indexes()));
         }
         finally {
            await target.close();
         }
      });

      it('are compared, and the partitions that are not are told', async () => {
         const { source } = await read(place, { ...place, schema: 'dbo' });
         expect(source.objects.find(({ name }) => name === 'v').properties.indexes.split(';\n')).toHaveLength(5);
         expect(source.notices).toContainEqual(expect.objectContaining({ code: 'partitions', names: ['v'] }));
      });

      it('keep their comments in a migration script', async () => {
         const target = await openPlace(engine, 'it_view_indexes_dst');
         const comments = async () => (await indexes('v', target.schema) as unknown as { name: string; comment: string }[]).filter(({ comment }) => comment).map(({ name, comment }) => [name, comment]);
         try {
            await target.reset();
            await copy(place, target);
            await run(`DROP VIEW ${target.schema}.v`);
            await migrate(place, target);
            expect(await comments()).toEqual([['the]key', 'it\'s the key']]);

            await run(`EXEC sys.sp_updateextendedproperty N'MS_Description', N'another', 'SCHEMA', '${target.schema}', 'VIEW', 'v', 'INDEX', 'the]key'`);
            await run(`DROP INDEX ix_t ON ${target.schema}.v`);
            await migrate(place, target);
            expect(await indexes('v', target.schema)).toHaveLength(5);
            expect(await comments()).toEqual([['the]key', 'another']]);
         }
         finally {
            await target.close();
         }
      });

      it('are in a dump, also of a view without them', async () => {
         const before = await indexes();
         await run(`CREATE VIEW ${SCHEMA}.[w]]x] AS SELECT 1 AS a`);
         const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-indexes-'));
         try {
            const outputFile = path.join(dir, 'dump.sql');
            const options = { schema: SCHEMA, outputFile, outputFormat: 'sql', includes: { views: true }, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' };
            await (await getEngine(engine.name).createExporter(place.client, [], options as never)).run();
            const dump = fs.readFileSync(outputFile, 'utf8');
            await place.client.raw(dump);
            expect(await indexes()).toEqual(withoutSpaces(before));
            expect(await indexes('[w]]x]')).toEqual([]);
         }
         finally {
            await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 });
         }
      });

      it.each([
         ['without one of their columns', `SELECT id, n, d FROM ${SCHEMA}.t`, /view has not been changed.*ix_t/is],
         ['with a wrong query', `SELECT id, missing FROM ${SCHEMA}.t`, /^(?!.*has not been changed).*missing/is]
      ])('stay if the view cannot be saved: %s', async (_, sql, error) => {
         const before = await indexes();
         for (const name of ['v', 'w]x']) {
            await expect(save({ sql, name })).rejects.toThrow(error);
            expect(await indexes()).toEqual(before);
            expect(await exists('[w]]x]')).toBe(false);
         }
         expect((await run('SELECT @@TRANCOUNT AS n'))[0].n).toBe(0);
         expect((await place.client.getViewInformations({ schema: SCHEMA, view: 'v' })).sql).toBe(QUERY);
      });
   });
}
