/**
 * Query results as the query tab receives them (nest + details).
 */
import { BINARY, BLOB, LONG_TEXT, TEXT } from 'common/fieldTypes';
import { resultColumns, sortedQuery, withWrittenColumns } from 'common/libs/sortedQuery';
import { describe, expect, it } from 'vitest';

import { formatBatches } from '../../src/main/libs/dataExport/rowsFormat';
import { formatCellValue } from '../../src/renderer/libs/cellText';
import { fieldForKey } from '../../src/renderer/libs/charts/chartFields';
import { exportedNames } from '../../src/renderer/libs/exportRows';
import { getTestEngines } from './helpers/engines';

interface Field { name: string; alias: string; table: string }

for (const engine of getTestEngines()) {
   describe(`${engine.name} query results`, () => {
      // #634, #975: columns with the same name were hidden or showed the values of another column
      it('keeps every column when names are duplicated', async () => {
         const client = await engine.connect();
         try {
            const from = engine.name === 'firebird' ? ' FROM RDB$DATABASE' : '';
            const result = await client.raw(`SELECT 1 AS a, 2 AS a, 3 AS b${from}`, { nest: true, details: true, comments: false, schema: engine.schema, autocommit: true });
            const { fields, rows } = Array.isArray(result) ? result[0] : result;
            const row: Record<string, unknown> = rows[0];

            // The value of each column, found with the keys the result table uses (alias, table.alias)
            const values = (fields as Field[]).map(field => {
               const key = [field.alias, `${field.table ?? ''}.${field.alias}`].find(k => k in row);
               return Number(row[key]);
            });

            expect(fields).toHaveLength(3);
            expect(Object.keys(row)).toHaveLength(3);
            expect(values).toEqual([1, 2, 3]);
         }
         finally {
            await client.destroy();
         }
      });

      it('names the columns of the exported rows of the grid as the export of all the rows', async () => {
         const client = await engine.connect();
         const q = (id: string) => client.dialect.quoteIdentifier(id);
         const table = engine.name === 'firebird' ? q('it_export_names') : `${q(engine.schema)}.${q('it_export_names')}`;
         try {
            await client.raw(`DROP TABLE ${table}`).catch((): null => null);
            await client.raw(`CREATE TABLE ${table} (${q('id')} INTEGER, ${q('price.eur')} INTEGER)`);
            await client.raw(`INSERT INTO ${table} VALUES (1, 2)`);
            const query = `SELECT a.*, b.${q('id')}, 1 AS ${q('n')}, a.${q('id')} AS ${q('x')} FROM ${table} a, ${table} b`;
            const { rows, fields } = await client.raw(query, { nest: true, details: true, schema: engine.schema, autocommit: true });
            const names = exportedNames(Object.fromEntries(Object.keys(rows[0]).map(key => [key, fieldForKey(fields, key)])));
            expect([...names.values()]).toEqual(['id', 'price.eur', 'id_2', 'n', 'x']);

            let text = '';
            for await (const part of formatBatches(client.streamRows({ query, schema: engine.schema }), { type: 'csv', table: 't', client: engine.name })) text += part;
            expect(text.split('\n')[0].split(';')).toEqual([...names.values()]);
         }
         finally {
            await client.raw(`DROP TABLE ${table}`).catch((): null => null);
            await client.destroy();
         }
      });

      // MySQL and SQL Server gave no name to the computed columns, and the grid sorts only when every column has one
      it('names the computed columns', async () => {
         const client = await engine.connect();
         try {
            const from = engine.name === 'firebird' ? ' FROM RDB$DATABASE' : '';
            const result = await client.raw(`SELECT 1 + 1 AS total, UPPER('x') AS total, COUNT(*)${from}`, { nest: true, details: true, comments: false, schema: engine.schema, autocommit: true });
            const { fields } = Array.isArray(result) ? result[0] : result;
            expect((fields as Field[]).map(field => field.name)).toEqual([expect.stringMatching(/^total$/i), expect.stringMatching(/^total/i), expect.stringMatching(/./)]);
            // Not taken for a column of a table: the grid would let its cells be edited
            expect((fields as (Field & { key?: string })[]).every(field => !field.table && !field.key)).toBe(true);
         }
         finally {
            await client.destroy();
         }
      });

      // The query becomes a subquery, where SQL Server refuses the columns without a name
      it.runIf(engine.name === 'mssql')('sorts a limited query with unnamed columns', async () => {
         const client = await engine.connect();
         try {
            const params = { nest: true, details: true, comments: false, schema: engine.schema, autocommit: true };
            const query = 'SELECT TOP 3 id, id * 2, id * 3 FROM (VALUES (1), (2), (3), (4)) t(id) ORDER BY id';
            const run = async (sql: string) => {
               const result = await client.raw(sql, params);
               return Array.isArray(result) ? result[0] : result;
            };
            const names = (fields: Field[]) => fields.map(field => field.alias);

            const written = await run(query);
            expect(names(written.fields)).toEqual(['id', '(No column name)', '(No column name)_2']);

            const sorted = await run(sortedQuery(query, 'mssql', 2, 'desc', { columns: written.fields }));
            expect(names(sorted.fields)).toEqual(names(written.fields));
            expect(sorted.rows.map((row: Record<string, unknown>) => row['(No column name)'])).toEqual([6, 4, 2]);
         }
         finally {
            await client.destroy();
         }
      });

      // Several engines refuse a subquery with the same name twice
      it('sorts a limited query with columns of the same name', async () => {
         const client = await engine.connect();
         const args = { nest: true, details: true, comments: false, schema: engine.schema, autocommit: true };
         const run = async (sql: string) => {
            const result = await client.raw(sql, args);
            return Array.isArray(result) ? result[0] : result;
         };
         const drop = async () => {
            for (const table of ['sort_a', 'sort_b']) await run(`DROP TABLE ${table}`).catch((): null => null);
         };
         const limited = (columns: string, rest: string) => ({
            mssql: `SELECT TOP 2 ${columns} FROM ${rest}`,
            firebird: `SELECT FIRST 2 ${columns} FROM ${rest}`
         } as Record<string, string>)[engine.name] ?? `SELECT ${columns} FROM ${rest} LIMIT 2`;
         const { number } = await client.getVersion();

         try {
            await drop();
            await run('CREATE TABLE sort_a (id INT NOT NULL PRIMARY KEY)');
            await run('CREATE TABLE sort_b (id INT NOT NULL PRIMARY KEY, a INT)');
            for (const i of [1, 2, 3]) {
               await run(`INSERT INTO sort_a VALUES (${i})`);
               await run(`INSERT INTO sort_b VALUES (${i * 10}, ${4 - i})`);
            }

            const queries = [
               limited('a.id, b.id, a.id * 2, COUNT(*)', 'sort_a a JOIN sort_b b ON b.a = a.id GROUP BY a.id, b.id ORDER BY a.id'),
               // The same table twice
               limited('x.id, y.id', 'sort_a x JOIN sort_a y ON y.id = 4 - x.id ORDER BY x.id'),
               limited('id AS v, a AS v', 'sort_b ORDER BY id')
            ];
            for (const query of queries) {
               const written = await run(query);
               const sql = sortedQuery(query, engine.name, 1, 'desc', { columns: written.fields, version: number });
               const sorted = withWrittenColumns(await run(sql), resultColumns(written));
               expect(written.rows).toHaveLength(2);
               expect(sorted.rows, sql).toEqual([...written.rows].reverse());
               expect(sorted.fields).toEqual(written.fields);
            }
         }
         finally {
            await drop();
            await client.destroy();
         }
      });

      // SQLite returned none: foreign keys had no select in the grid and no mark in the insert rows modal
      it('returns the foreign keys of the table', async () => {
         const client = await engine.connect();
         const q = (id: string) => engine.name === 'mysql' || engine.name === 'maria' ? `\`${id}\`` : `"${id}"`;
         const table = (id: string) => ['firebird', 'sqlite'].includes(engine.name) ? q(id) : `${q(engine.schema)}.${q(id)}`;
         const drop = async () => {
            for (const id of ['it_fk_child', 'it_fk_parent'])
               await client.raw(`DROP TABLE ${table(id)}`).catch((): null => null);
         };
         try {
            await drop();
            await client.raw(`CREATE TABLE ${table('it_fk_parent')} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('name')} VARCHAR(50))`);
            await client.raw(`CREATE TABLE ${table('it_fk_child')} (
               ${q('id')} INTEGER NOT NULL PRIMARY KEY,
               ${q('parent_id')} INTEGER,
               FOREIGN KEY (${q('parent_id')}) REFERENCES ${table('it_fk_parent')} (${q('id')})
            )`);
            await client.raw(`INSERT INTO ${table('it_fk_parent')} (${q('id')}, ${q('name')}) VALUES (1, 'A long description')`);

            // Same query as the table data tab (ipc-handlers/tables.ts)
            const { keys } = await client.select('*').schema(engine.schema).from('it_fk_child').run({ details: true, schema: engine.schema });
            expect(keys).toHaveLength(1);
            expect(keys[0]).toMatchObject({ field: 'parent_id', refTable: 'it_fk_parent', refField: 'id' });

            // Description of the referenced rows in the select of the column (get-foreign-list)
            const { rows } = await client.select(`${client.dialect.leftText(q('name'), 6)} AS foreign_description`)
               .schema(engine.schema).from('it_fk_parent').run();
            expect(Object.values(rows[0] as Record<string, string>)[0]).toBe('A long');
         }
         finally {
            await drop();
            await client.destroy();
         }
      });

      // #1040: only the first result set of a procedure was shown
      it('returns every result set of a procedure', async ({ skip }) => {
         if (engine.name !== 'mysql' && engine.name !== 'maria') skip();
         const client = await engine.connect();
         const proc = `\`${engine.schema}\`.\`it_multi_results\``;
         try {
            await client.raw(`DROP PROCEDURE IF EXISTS ${proc}`);
            await client.raw(`CREATE PROCEDURE ${proc}() BEGIN SELECT 1 AS a; SELECT 2 AS b, 3 AS c; END`, { split: false });

            const result = await client.raw(`CALL ${proc}()`, { nest: true, details: true, schema: engine.schema, autocommit: true });
            expect(Array.isArray(result)).toBe(true);
            expect(result.map((set: { fields: Field[] }) => set.fields.map(f => f.alias))).toEqual([['a'], ['b', 'c']]);
            expect(result.map((set: { rows: Record<string, unknown>[] }) => set.rows.map(row => Object.values(row).map(Number)))).toEqual([[[1]], [[2, 3]]]);

            const single = await client.raw(`CALL ${proc}()`, { nest: false });
            expect(single.map((set: { rows: Record<string, unknown>[] }) => set.rows.map(row => Object.entries(row).map(([k, v]) => [k, Number(v)]))))
               .toEqual([[[['a', 1]]], [[['b', 2], ['c', 3]]]]);
         }
         finally {
            await client.raw(`DROP PROCEDURE IF EXISTS ${proc}`).catch((): null => null);
            await client.destroy();
         }
      });

      // UNHEX() was a VARCHAR: its bytes were shown as {"0":18}
      it('tells the bytes from the texts in the computed columns', async ({ skip }) => {
         if (engine.name !== 'mysql' && engine.name !== 'maria') skip();
         const client = await engine.connect();
         const table = `\`${engine.schema}\`.\`it_computed_types\``;
         const types = ['CHAR(3)', 'VARCHAR(3)', 'TINYTEXT', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'BINARY(3)', 'VARBINARY(3)', 'TINYBLOB', 'BLOB', 'MEDIUMBLOB', 'LONGBLOB'];
         const isBytes = (type: string) => /BLOB|BINARY/.test(type);
         try {
            await client.raw(`DROP TABLE IF EXISTS ${table}`);
            await client.raw(`CREATE TABLE ${table} (${types.map((type, i) => `c${i} ${type}`).join(', ')})`);
            await client.raw(`INSERT INTO ${table} VALUES (${types.map(type => isBytes(type) ? 'X\'120034\'' : '\'abc\'').join(', ')})`);

            // Expression, whether it gives bytes
            const expressions: [string, boolean][] = [
               ['UNHEX(\'120034\')', true], ['X\'120034\'', true], ['CAST(\'abc\' AS BINARY(3))', true], ['CONCAT(X\'120034\', 1)', true],
               ['(SELECT GROUP_CONCAT(X\'120034\'))', true], ['MD5(1)', false], ['CONCAT(1, 2)', false], ['REPEAT(\'a\', 99999)', false],
               ...types.flatMap((type, i): [string, boolean][] => [`MAX(c${i})`, `MIN(CONCAT(c${i}))`].map(sql => [sql, isBytes(type)]))
            ];
            const query = `SELECT ${expressions.map(([sql], i) => `${sql} AS e${i}`).join(', ')} FROM ${table}`;
            const { rows, fields } = await client.raw(query, { nest: true, details: true, schema: engine.schema, autocommit: true });
            const batches = [];
            for await (const batch of client.streamRows({ query, schema: engine.schema })) batches.push(batch);

            const results = [
               { fields, values: Object.values(rows[0]) },
               { fields: batches[0].fields, values: batches[0].rows[0] }
            ];
            for (const { fields, values } of results) {
               expect(fields).toHaveLength(expressions.length);
               expressions.forEach(([sql, bytes], i) => {
                  const { type } = fields[i];
                  expect([sql, type, [...BLOB, ...BINARY].includes(type), Buffer.isBuffer(values[i])]).toEqual([sql, type, bytes, bytes]);
                  if (!bytes) expect([...TEXT, ...LONG_TEXT], sql).toContain(type);
                  expect(String(formatCellValue(values[i], type)), sql).not.toContain('{');
               });
            }

            // The largest types keep their size in the result
            const columns = await client.raw(`SELECT ${types.map((_, i) => `c${i}`).join(', ')} FROM ${table}`);
            expect(columns.fields.map((field: { type: string }) => field.type)).toEqual(types.map(type => type.replace(/\(.*/, '')));
         }
         finally {
            await client.raw(`DROP TABLE IF EXISTS ${table}`).catch((): null => null);
            await client.destroy();
         }
      });

      // The query tab removes comments and splits the script: string literals must reach the server unchanged
      it('sends string literals unchanged', async () => {
         const client = await engine.connect();
         try {
            const literal = 'a;\n   b /* c */ --d #e';
            const from = engine.name === 'firebird' ? ' FROM RDB$DATABASE' : '';
            const sql = `-- first;\nSELECT 1 AS n${from}; /* second; */ SELECT ${client.dialect.quoteString(literal)} AS v${from};`;
            const results = await client.raw(sql, { nest: true, details: false, comments: false, schema: engine.schema, autocommit: true });

            expect(results).toHaveLength(2);
            const row: Record<string, unknown> = results[1].rows[0];
            expect(Object.values(row)[0]).toBe(literal);
         }
         finally {
            await client.destroy();
         }
      });
   });
}
