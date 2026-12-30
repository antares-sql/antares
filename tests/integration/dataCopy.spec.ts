/**
 * Copy of the tables of a schema to another engine, with the task of the app: every engine to every other one. The rows
 * are read back with the reader of the destination, and have to be the ones of the source.
 */
import { ConversionPreview } from 'common/interfaces/conversion';
import { conflictKey, CopySchemaParams } from 'common/interfaces/copy';
import { ExportOptions, ExportState } from 'common/interfaces/exporter';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { prepareDataCopy, prepareFile, previewCopy, previewFile } from '../../src/main/libs/dataCopy/prepareDataCopy';
import { CopyValue, isInvalid } from '../../src/main/libs/dataCopy/values';
import { loadEngine } from '../../src/main/libs/db/EngineRegistry';
import { readScriptSchemas } from '../../src/main/libs/importers/readScriptSchemas';
import { createCopyTask, createExportTask, createImportTask } from '../../src/main/workers/transferTask';
import { importDestination } from '../../src/renderer/libs/importTarget';
import { EngineName, getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';
import { readRows } from './helpers/readRows';

const all = (tables: string[]) => tables.map(table => ({ table, includeStructure: true, includeContent: true }));

async function tablesOf ({ client, schema }: Place): Promise<string[]> {
   const structure = await client.getStructure(new Set([schema]));
   return structure.find((s: { name: string }) => s.name === schema).tables.filter((t: { type: string }) => t.type === 'table').map((t: { name: string }) => t.name);
}

async function paramsOf (source: Place, target: Place, params: Partial<CopySchemaParams> = {}): Promise<CopySchemaParams> {
   return {
      taskId: 'copy', uid: 'src', targetUid: 'dst', schema: source.schema, targetSchema: target.schema, tables: all(await tablesOf(source)), includes: {}, ...params
   };
}

/** The main process and the task of the worker */
async function copy (source: Place, target: Place, params: Partial<CopySchemaParams> = {}, onMessage?: (type: string, cancel: () => void, payload: ExportState) => void) {
   const complete = await paramsOf(source, target, params);
   const preview = await previewCopy(source.client, target.client, complete);
   const prepared = await prepareDataCopy(source.client, target.client, { ...complete, facts: preview.facts });
   if ('conflicts' in prepared) return { type: 'conflicts', conflicts: prepared.conflicts, preview };

   return await new Promise<{ type: string; error?: string; conflicts?: unknown[]; preview: ConversionPreview }>(resolve => {
      const handler = createCopyTask({
         send: ({ type, payload }) => {
            onMessage?.(type, () => handler({ type: 'cancel' }), payload);
            if (['end', 'cancel', 'error'].includes(type)) resolve({ type, error: type === 'error' ? payload : undefined, preview });
         },
         logError: () => null,
         onClosed: () => null
      });
      handler({ type: 'init', ...prepared.data });
   });
}

/** Runs a task to its end, with its messages */
function runTask (create: typeof createExportTask, init: Record<string, unknown>, onMessage?: (type: string, cancel: () => void) => void) {
   return new Promise<{ type: string; error?: string; errors: { sql: string; message: string }[] }>(resolve => {
      const errors: { sql: string; message: string }[] = [];
      const handler = create({
         send: ({ type, payload }) => {
            onMessage?.(type, () => handler({ type: 'cancel' }));
            if (type === 'query-error') errors.push(payload as never);
            if (['end', 'cancel', 'error'].includes(type)) resolve({ type, error: type === 'error' ? String(payload) : undefined, errors });
         },
         logError: () => null,
         onClosed: () => null
      });
      handler({ type: 'init', ...init });
   });
}

/** The file of the export window for another engine: main and the task of the worker */
async function exportFile (source: Place, client: EngineName, file: string, options: Partial<ExportOptions> = {}, names?: string[], onMessage?: (type: string, cancel: () => void) => void) {
   const tables = all(names ?? await tablesOf(source)).map(table => ({ ...table, includeDropStatement: true }));
   const params = { schema: source.schema, tables };
   const preview = await previewFile(source.client, client, params);
   const conversion = await prepareFile(source.client, params, { client, facts: preview.facts });
   const result = await runTask(createExportTask, {
      client: { name: source.client._client, config: await source.client.getDbConfig() },
      tables,
      options: { ...params, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes', ...options, conversion }
   }, onMessage);
   return { ...result, preview };
}

/** The import of the app, with the choices of its window for a schema */
async function importFile (target: Place, file: string) {
   const { client } = target;
   const type = client._client;
   const hasSchemas = !['sqlite', 'firebird'].includes(type);
   const destination = importDestination(await client.getStructure(new Set()), hasSchemas, target.schema, target.schema, await readScriptSchemas(client, type, file));
   return await runTask(createImportTask as never, { dbConfig: await client.getDbConfig(), options: { uid: 'dst', type, file, ...destination } });
}

/** The same text for the values that mean the same: 1 and true, 1.50 and 1.5, bytes and their hexadecimal */
function canonical (value: CopyValue, sourceKind: string, fraction: number): string | null {
   if (value === null || isInvalid(sourceKind as never, value)) return value === null || !['float'].includes(sourceKind) ? null : String(value);
   if (typeof value === 'boolean') return value ? '1' : '0';
   if (Buffer.isBuffer(value)) return value.toString('hex');
   switch (sourceKind) {
      case 'boolean': return /^(?:true|1)$/.test(value) ? '1' : '0';
      case 'float': return String(Number(value));
      case 'integer':
      case 'decimal': return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
      case 'json': return JSON.stringify(JSON.parse(value), (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v);
      case 'date': return value.slice(0, 10);
      case 'time':
      case 'timestamp':
      case 'timestamptz': return value.replace(/\.(\d+)$/, (_, digits: string) => `.${digits.slice(0, fraction)}`).replace(/\.0*$|(\.\d*?)0+$/, '$1');
      case 'uuid': return value.toLowerCase();
      default: return value;
   }
}

/** Digits of the fractions each engine keeps */
const FRACTION: Record<EngineName, number> = { mysql: 6, maria: 6, pg: 6, sqlite: 9, firebird: 4, mssql: 7, duckdb: 6 };

const sorted = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).sort();

async function expectSameRows (source: Place, target: Place, table: string, engine: EngineName, preview: ConversionPreview) {
   const from = await readRows(source, table);
   const converted = preview.tables.find(item => item.source === table);
   const to = await readRows(target, converted.name);
   const kinds = new Map(converted.columns.map(column => [column.name, column.sourceKind]));
   const normalize = (rows: Record<string, CopyValue>[], nameOf: (name: string) => string) => sorted(rows.map(row => Object.fromEntries(converted.columns.map(({ source, name }) => {
      const value = canonical(row[nameOf(source)], kinds.get(name), FRACTION[engine]);
      return [source, value];
   }))));
   expect(from.rows.length).toBeGreaterThan(0);
   expect(normalize(to.rows, name => converted.columns.find(({ source }) => source === name).name)).toEqual(normalize(from.rows, name => name));
}

/** `$` is the schema with the dot, quoted, where the names need it */
interface Scenario { setup: string[] }

/** Two keys on more columns, one of a table to itself, one numbered column, comments and a partial index where they exist */
const common = (numbered: string, text: string) => [
   `CREATE TABLE $parent (id ${numbered}, code INT NOT NULL, name ${text}, CONSTRAINT uq_parent UNIQUE (code, name))`,
   `CREATE TABLE $child (a INT NOT NULL, b INT NOT NULL, parent_code INT, parent_name ${text}, CONSTRAINT pk_child PRIMARY KEY (a, b), CONSTRAINT fk_child FOREIGN KEY (parent_code, parent_name) REFERENCES $parent (code, name))`,
   'CREATE TABLE $tree (id INT NOT NULL, parent_id INT, CONSTRAINT pk_tree PRIMARY KEY (id), CONSTRAINT fk_tree FOREIGN KEY (parent_id) REFERENCES $tree (id))',
   'INSERT INTO $parent (code, name) VALUES (1, \'a\')',
   'INSERT INTO $parent (code, name) VALUES (1, \'it\'\'s ; -- "x" \')',
   'INSERT INTO $parent (code, name) VALUES (2, NULL)',
   'INSERT INTO $child VALUES (1, 1, 1, \'a\')',
   'INSERT INTO $child VALUES (1, 2, NULL, NULL)',
   'INSERT INTO $tree VALUES (3, NULL)',
   'INSERT INTO $tree VALUES (1, 3)',
   'INSERT INTO $tree VALUES (2, 1)',
   'CREATE INDEX ix_child ON $child (parent_name)'
];

const mysql: Scenario = {
   setup: [
      ...common('INT AUTO_INCREMENT PRIMARY KEY', 'VARCHAR(50)').map(sql => sql.replace(/REFERENCES \$(\w+)/, 'REFERENCES $1')),
      `CREATE TABLE \`$Odd types\` (
         id BIGINT UNSIGNED PRIMARY KEY, flag TINYINT(1), tiny TINYINT(1), small SMALLINT UNSIGNED, big BIGINT, price DECIMAL(20,6), f FLOAT, d DOUBLE, c CHAR(5), v VARCHAR(20) DEFAULT 'it''s' COMMENT 'a ''comment''',
         t LONGTEXT, e ENUM('a','b''c') NOT NULL DEFAULT 'a', s SET('x','y'), j JSON, bin VARBINARY(20), bl LONGBLOB, bi BIT(1), bits BIT(10), day DATE, dt DATETIME(6) DEFAULT CURRENT_TIMESTAMP(6), ts TIMESTAMP(3) NULL, tm TIME, y YEAR,
         gen INT AS (small + 1) STORED, \`Select "x"\` INT
      )`,
      `INSERT INTO \`$Odd types\` (id, flag, tiny, small, big, price, f, d, c, v, t, e, s, j, bin, bl, bi, bits, day, dt, ts, tm, y, \`Select "x"\`) VALUES
         (18446744073709551615, 1, 5, 65535, -9223372036854775808, 12345678901234.123456, 1.5, 1.7976931348623157e308, 'ab', 'è 日本 😀 \\\\ ''', REPEAT('long ', 5000), 'b''c', 'x,y', '{"a":[1,"è"],"b":null}', 0x00FF27, 0x00010203FFFE, 1, b'1000000001', '9999-12-31', '2024-02-29 23:59:59.123456', '2024-06-01 10:00:00.123', '23:59:59', 2024, 7),
         (0, 0, 0, 0, 9223372036854775807, -0.000001, 0, 2.3e-300, '', '', '', 'a', '', '[]', '', '', 0, 0, '1000-01-01', '1000-01-01 00:00:00', NULL, '00:00:00', NULL, NULL),
         (1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'a', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`,
      'CREATE VIEW $v AS SELECT id FROM $parent'
   ]
};

const scenarios: Record<EngineName, Scenario> = {
   mysql,
   maria: mysql,
   pg: {
      setup: [
         ...common('INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY', 'VARCHAR(50)'),
         'CREATE TYPE $mood AS ENUM (\'sad\', \'it\'\'s ok\')',
         'CREATE DOMAIN $euro AS NUMERIC(12,2)',
         `CREATE TABLE $"Odd types" (
            id UUID PRIMARY KEY, flag BOOLEAN DEFAULT true, small SMALLINT, big BIGINT, price NUMERIC, dom $euro, f REAL, d DOUBLE PRECISION, c CHAR(5), v VARCHAR(20) DEFAULT 'it''s', t TEXT,
            e $mood, l INT[], j JSONB, b BYTEA, day DATE, dt TIMESTAMP DEFAULT now(), tz TIMESTAMPTZ, tm TIME, iv INTERVAL, ip INET, m MONEY, "Select" INT
         )`,
         'COMMENT ON COLUMN $"Odd types".v IS \'a \'\'comment\'\'\'',
         `INSERT INTO $"Odd types" VALUES
            ('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11', true, -32768, 9223372036854775807, 123456789012345.123456789, 12.5, 1.5, 1.7976931348623157e308, 'ab', 'è 日本 😀 \\ ''', repeat('long ', 5000), 'it''s ok', '{1,NULL,3}', '{"a":[1,"è"],"b":null}', '\\x00FF27', '9999-12-31', '2024-02-29 23:59:59.123456', '2024-06-01 10:00:00.123+02', '23:59:59.5', '1 day 02:00', '10.0.0.0/8', 12.34, 1),
            ('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A12', false, 0, 0, -0.1, 0, 0, 2.3e-300, '', '', '', 'sad', '{}', '[]', '', '0001-01-01', '0001-01-01', '1970-01-01 00:00Z', '00:00', NULL, NULL, NULL, NULL),
            ('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A13', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'infinity', NULL, NULL, NULL, NULL, NULL, NULL, NULL)`,
         'CREATE UNIQUE INDEX uq_part ON $child (parent_code) WHERE parent_code IS NOT NULL',
         'CREATE TABLE $events (id INT NOT NULL, day DATE NOT NULL, PRIMARY KEY (id, day)) PARTITION BY RANGE (day)',
         'CREATE TABLE $events_2023 PARTITION OF $events FOR VALUES FROM (\'2023-01-01\') TO (\'2024-01-01\')',
         'CREATE TABLE $events_2024 PARTITION OF $events FOR VALUES FROM (\'2024-01-01\') TO (\'2025-01-01\')',
         'INSERT INTO $events VALUES (1, \'2023-05-05\'), (2, \'2024-05-05\')'
      ]
   },
   sqlite: {
      setup: [
         ...common('INTEGER PRIMARY KEY AUTOINCREMENT', 'VARCHAR(50)').map(sql => sql.replace(/REFERENCES \$(\w+)/, 'REFERENCES $1').replace('INDEX ix_child ON $child', 'INDEX ix_child ON child')),
         'CREATE TABLE $"Odd types" (id INTEGER PRIMARY KEY, flag BOOLEAN DEFAULT 1, big BIGINT, price DECIMAL(10,2), f REAL, v VARCHAR(20) DEFAULT \'it\'\'s\', t TEXT, b BLOB, day DATE, dt DATETIME DEFAULT CURRENT_TIMESTAMP, mixed INTEGER, anything, "Select" INT)',
         'INSERT INTO $"Odd types" VALUES (1, 1, 9223372036854775807, 12.5, 1.5, \'è 日本 😀 \\ \'\'\', \'long\', X\'00FF27\', \'9999-12-31\', \'2024-02-29 23:59:59\', \'not a number\', 1.5, 1)',
         'INSERT INTO $"Odd types" VALUES (2, 0, -9223372036854775808, -0.01, 2.3e-300, \'\', \'\', X\'\', \'0001-01-01\', \'2024-01-01 10:20\', 5, \'x\', NULL)',
         'INSERT INTO $"Odd types" VALUES (3, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)'
      ]
   },
   firebird: {
      setup: [
         ...common('INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY', 'VARCHAR(50)').map(sql => sql.replace(/\$/g, '')),
         `CREATE TABLE "Odd types" (id INT NOT NULL PRIMARY KEY, flag BOOLEAN DEFAULT TRUE, small SMALLINT, big BIGINT, price DECIMAL(18,4), f FLOAT, d DOUBLE PRECISION, c CHAR(5), v VARCHAR(20) DEFAULT 'it''s',
            t BLOB SUB_TYPE TEXT, b BLOB SUB_TYPE BINARY, bin CHAR(4) CHARACTER SET OCTETS, dat DATE, dt TIMESTAMP DEFAULT CURRENT_TIMESTAMP, tm TIME, "Select" INT)`,
         'INSERT INTO "Odd types" VALUES (1, TRUE, -32768, 9223372036854775807, 12345678901234.1234, 1.5, 1.7976931348623157e308, \'ab\', \'è 日本 😀 \\ \'\'\', \'long\', X\'00FF27\', X\'00FF2700\', \'9999-12-31\', \'2024-02-29 23:59:59.1234\', \'23:59:59\', 1)',
         'INSERT INTO "Odd types" VALUES (2, FALSE, 0, 0, -0.0001, 0, 1e-300, \'\', \'\', \'\', X\'\', X\'00000000\', \'0001-01-01\', \'0001-01-01 00:00:00\', \'00:00:00\', NULL)',
         'INSERT INTO "Odd types" VALUES (3, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)'
      ]
   },
   mssql: {
      setup: [
         ...common('INT IDENTITY(1,1) PRIMARY KEY', 'NVARCHAR(50)'),
         `CREATE TABLE $[Odd types] (id UNIQUEIDENTIFIER PRIMARY KEY, flag BIT DEFAULT 1, tiny TINYINT, big BIGINT, price DECIMAL(38,10), mon MONEY, f REAL, d FLOAT, c NCHAR(5), v NVARCHAR(20) DEFAULT N'it''s',
            t NVARCHAR(MAX), b VARBINARY(MAX), day DATE, dt DATETIME2(7) DEFAULT CURRENT_TIMESTAMP, old DATETIME, tz DATETIMEOFFSET(7), tm TIME(7), x XML, [Select] INT)`,
         `INSERT INTO $[Odd types] VALUES
            ('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11', 1, 255, 9223372036854775807, 1234567890123456789012345678.0123456789, 922337203685477.5807, 1.5, 1.7976931348623157e308, N'ab', N'è 日本 😀 \\ ''', REPLICATE(CAST(N'long ' AS NVARCHAR(MAX)), 5000), 0x00FF27, '9999-12-31', '2024-02-29T23:59:59.1234567', '2024-01-01T10:00:00.003', '2024-06-01T10:00:00.1234567+02:00', '23:59:59.1234567', '<a>1</a>', 1),
            ('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A12', 0, 0, 0, -0.0000000001, -0.0001, 0, 2.3e-308, N'', N'', N'', 0x, '0001-01-01', '0001-01-01', '1753-01-01', '1970-01-01T00:00:00Z', '00:00', '', NULL),
            ('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A13', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`
      ]
   },
   duckdb: {
      setup: [
         'CREATE SEQUENCE $parent_seq',
         ...common('INT PRIMARY KEY DEFAULT nextval(\'@parent_seq\')', 'VARCHAR').map(sql => sql.replace(/CONSTRAINT \w+ /g, '')),
         `CREATE TABLE $"Odd types" (id UUID PRIMARY KEY, flag BOOLEAN DEFAULT true, small UTINYINT, big UBIGINT, huge HUGEINT, price DECIMAL(38,10), f FLOAT, d DOUBLE, v VARCHAR DEFAULT 'it''s', e ENUM('a', 'b''c'), l INT[], st STRUCT(a INT, b VARCHAR), j JSON, b BLOB,
            day DATE, dt TIMESTAMP DEFAULT current_localtimestamp(), tz TIMESTAMPTZ, tm TIME, iv INTERVAL, "Select" INT)`,
         `INSERT INTO $"Odd types" VALUES
            ('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', true, 255, 18446744073709551615, 170141183460469231731687303715884105727, 1234567890123456789012345678.0123456789, 1.5, 1.7976931348623157e308, 'è 日本 😀 \\ ''', 'b''c', [1, NULL, 3], {'a': 1, 'b': 'x'}, '{"a":[1,"è"],"b":null}', '\\x00\\xFF\\x27'::BLOB, '9999-12-31', '2024-02-29 23:59:59.123456', '2024-06-01 10:00:00.123+02', '23:59:59.5', INTERVAL 1 DAY, 1),
            ('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12', false, 0, 0, -5, -0.0000000001, 0, 2.3e-300, '', 'a', [], NULL, '[]', ''::BLOB, '0001-01-01', '0001-01-01', '1970-01-01 00:00:00+00', '00:00:00', NULL, NULL),
            ('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'infinity', NULL, NULL, NULL, NULL, NULL)`
      ]
   }
};

const engines = getTestEngines();
/** Sources to test, to run them in parallel: all of them by default */
const sources = (process.env.ANTARES_TEST_COPY_SOURCE?.split(',') ?? engines.map(({ name }) => name)) as EngineName[];
const isSameKind = (a: string, b: string) => a === b || [a, b].every(name => ['mysql', 'maria'].includes(name));

const quoted = ({ client, schema }: Place) => ['firebird'].includes(client._client) ? '' : `${client.dialect.quoteIdentifier(schema)}.`;
const run = async (place: Place, sql: string) => {
   // In MySQL the quotes are around the schema and the name
   const text = sql.replace(/`\$([^`]+)`/g, (_, name) => `${quoted(place)}\`${name}\``).replaceAll('@', `${place.schema}.`).replaceAll('$', quoted(place));
   return (await place.client.raw(text, { split: false })).rows;
};

describe.each(sources)('from %s', name => {
   const sourceEngine = engines.find(engine => engine.name === name);
   let source: Place;

   beforeAll(async () => {
      source = await openPlace(sourceEngine, `it_data_${name}`);
      await source.reset();
      for (const sql of scenarios[name].setup) await run(source, sql);
   });
   afterAll(async () => {
      await source?.close();
   });

   describe.each(engines.filter(target => !isSameKind(name, target.name)))('to $name', targetEngine => {
      let target: Place;

      beforeAll(async () => {
         target = await openPlace(targetEngine, `it_data_${name}_to`);
      });
      beforeEach(async () => {
         await target.reset();
      });
      afterAll(async () => {
         await target?.close();
      });

      it('copies the rows, the keys and the numbering', async () => {
         const states: ExportState[] = [];
         const { type, error, preview } = await copy(source, target, {}, (type, _, payload) => type === 'export-progress' && states.push(payload));
         expect({ type, error }).toEqual({ type: 'end', error: undefined });
         expect(preview.existing).toEqual([]);

         // The rows are counted before, also the ones of the partitions: the progress never goes back, or over the end
         const { rows, totalItems, currentItemIndex } = states.at(-1);
         expect(rows).toBeGreaterThan(0);
         expect({ totalItems, currentItemIndex }).toEqual({ totalItems: rows + preview.tables.length, currentItemIndex: totalItems });
         expect(states.slice(1).every((state, i) => !i || state.currentItemIndex >= states[i].currentItemIndex)).toBe(true);

         for (const { source: table } of preview.tables) await expectSameRows(source, target, table, targetEngine.name, preview);

         const reader = (await loadEngine(target.client._client)).createSchemaReader(target.client);
         const { tables } = await reader.readSchema(target.schema, preview.tables.map(({ name }) => name));
         const child = tables.find(({ name }) => /^child$/i.test(name));
         const tree = tables.find(({ name }) => /^tree$/i.test(name));
         expect(child.foreigns.map(({ columns, refTable, refColumns }) => [columns.length, refTable.toLowerCase(), refColumns.length])).toEqual([[2, 'parent', 2]]);
         expect(tree.foreigns.map(({ refTable }) => refTable.toLowerCase())).toEqual(['tree']);
         expect(child.indexes.find(({ type }) => type === 'PRIMARY').columns.map(column => column.toLowerCase())).toEqual(['a', 'b']);

         const parent = preview.tables.find(({ name }) => /^parent$/i.test(name));
         const id = (text: string) => target.client.dialect.quoteIdentifier(parent.columns.find(({ name }) => name.toLowerCase() === text).name);
         const ref = `${quoted(target)}${target.client.dialect.quoteIdentifier(parent.name)}`;
         await target.client.raw(`INSERT INTO ${ref} (${id('code')}, ${id('name')}) VALUES (9, 'new')`, { split: false });
         const { rows: [{ last }] } = await target.client.raw(`SELECT MAX(${id('id')}) AS ${target.client.dialect.quoteIdentifier('last')} FROM ${ref}`);
         expect([4, 5]).toContain(Number(last)); // Firebird 3 leaves one out
      });

      it('writes a file that gives the same tables as the copy', async () => {
         const file = path.join(os.tmpdir(), `antares-converted-${name}-${targetEngine.name}-${process.pid}.${targetEngine.name === 'pg' ? 'sql.gz' : targetEngine.name === 'mssql' ? 'sql.zip' : 'sql'}`);
         const outputFormat = file.replace(/^.*?\.(sql.*)$/, '$1') as ExportOptions['outputFormat'];
         const engine = await loadEngine(target.client._client);
         const structureOf = async (names: string[]) => {
            const { tables } = await engine.createSchemaReader(target.client).readSchema(target.schema, names);
            // Names made by the server, and the types and the longest names of a version later than the one of the file
            const isFirebird = targetEngine.name === 'firebird';
            return tables.map(table => ({
               ...table,
               foreigns: table.foreigns.map(({ name, ...foreign }) => ({ ...foreign, name: isFirebird ? name.slice(0, 28) : name })),
               columns: table.columns.map(({ type, baseType, kind, length, fraction, precision, scale, ...column }) => ({ // eslint-disable-line @typescript-eslint/no-unused-vars
                  ...column,
                  ...(isFirebird ? {} : { type })
               })),
               indexes: table.indexes.map(({ name, ...index }) => ({ ...index, name: /^(?:RDB\$|INTEG_|PK__|\w+__\w+__)/.test(name) ? '' : name })).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1),
               checks: table.checks.length
            }));
         };
         try {
            expect((await copy(source, target)).type).toBe('end');
            const { preview, ...exported } = await exportFile(source, targetEngine.name, file, { outputFormat, targetSchema: target.schema, includeSchema: targetEngine.name === 'mssql' });
            expect(exported).toEqual({ type: 'end', error: undefined, errors: [] });
            const names = preview.tables.map(({ name }) => name);
            const copied = await structureOf(names);

            // Over the ones of the copy, that it drops
            expect(await importFile(target, file)).toEqual({ type: 'end', error: undefined, errors: [] });
            for (const { source: table } of preview.tables) await expectSameRows(source, target, table, targetEngine.name, preview);
            expect(await structureOf(names)).toEqual(copied);

            // The next number of the numbered column
            const parent = preview.tables.find(({ name }) => /^parent$/i.test(name));
            const id = (text: string) => target.client.dialect.quoteIdentifier(parent.columns.find(({ name }) => name.toLowerCase() === text).name);
            const ref = `${quoted(target)}${target.client.dialect.quoteIdentifier(parent.name)}`;
            await target.client.raw(`INSERT INTO ${ref} (${id('code')}, ${id('name')}) VALUES (9, 'new')`, { split: false });
            const { rows: [{ last }] } = await target.client.raw(`SELECT MAX(${id('id')}) AS ${target.client.dialect.quoteIdentifier('last')} FROM ${ref}`);
            expect([4, 5]).toContain(Number(last));
         }
         finally {
            fs.rmSync(file, { force: true });
         }
      });

      it('asks before replacing tables, then replaces them', async () => {
         expect((await copy(source, target)).type).toBe('end');
         const { type, conflicts } = await copy(source, target);
         expect(type).toBe('conflicts');
         const again = await copy(source, target, { replace: (conflicts as never[]).map(conflictKey) });
         expect(again.error).toBeUndefined();
         expect(again.preview.existing.length).toBe(again.preview.tables.length);
         await expectSameRows(source, target, again.preview.tables[0].source, targetEngine.name, again.preview);
      });

      it('leaves nothing when it stops', async () => {
         let messages = 0;
         const { type, error } = await copy(source, target, {}, (type, cancel) => {
            if (type === 'export-progress' && ++messages === 2) cancel();
         });
         expect({ type, error }).toEqual({ type: 'cancel', error: undefined });
         expect(await tablesOf(target)).toEqual([]);
      });
   });
});

/** One pair for each way to write: a single transaction, tracked tables, a table at a time */
const pairs = ([['mysql', 'pg'], ['pg', 'mysql'], ['pg', 'sqlite'], ['mysql', 'duckdb'], ['pg', 'mssql'], ['pg', 'firebird'], ['mysql', 'mssql']] as [EngineName, EngineName][])
   .filter(names => !process.env.ANTARES_TEST_COPY_SOURCE && names.every(name => engines.some(engine => engine.name === name)));

describe.each(pairs)('rules, %s to %s', (from, to) => {
   let source: Place;
   let target: Place;
   beforeAll(async () => {
      source = await openPlace(engines.find(({ name }) => name === from), `it_rules_${from}_${to}`);
      target = await openPlace(engines.find(({ name }) => name === to), `it_rules_${from}_${to}_to`);
   });
   beforeEach(async () => {
      await source.reset();
      await target.reset();
   });
   afterAll(async () => {
      await source?.close();
      await target?.close();
   });

   const quote = (name: string) => target.client.dialect.quoteIdentifier(name);
   const foreignsOf = async (table: string) => new Set((await target.client.getKeyUsage({ schema: target.schema, table })).map(({ refTable }: { refTable: string }) => refTable));

   it('copies tables that refer to each other', async () => {
      await run(source, 'CREATE TABLE $a (id INT PRIMARY KEY, b_id INT)');
      await run(source, 'CREATE TABLE $b (id INT PRIMARY KEY, a_id INT)');
      await run(source, 'INSERT INTO $a VALUES (1, 1)');
      await run(source, 'INSERT INTO $b VALUES (1, 1)');
      await run(source, 'ALTER TABLE $a ADD CONSTRAINT fk_ab FOREIGN KEY (b_id) REFERENCES $b (id)');
      await run(source, 'ALTER TABLE $b ADD CONSTRAINT fk_ba FOREIGN KEY (a_id) REFERENCES $a (id)');

      const { type, error, preview } = await copy(source, target);
      expect({ type, error }).toEqual({ type: 'end', error: undefined });
      const cut = preview.differences.filter(({ code }) => code === 'foreignKeyCycle').length;
      expect(cut).toBe(to === 'duckdb' ? 1 : 0);
      expect((await foreignsOf('a')).size + (await foreignsOf('b')).size).toBe(2 - cut);

      // Again, over them
      const replace = ['table a', 'table b'];
      expect((await copy(source, target, { replace })).error).toBeUndefined();
   });

   it('replaces only what was accepted, and never what others refer to', async () => {
      await run(source, 'CREATE TABLE $a (id INT PRIMARY KEY)');
      await run(source, 'INSERT INTO $a VALUES (1)');
      const ref = (name: string) => `${quoted(target)}${quote(name)}`;
      await target.client.raw(`CREATE TABLE ${ref('a')} (${quote('id')} INT NOT NULL PRIMARY KEY)`, { split: false });
      await target.client.raw(`CREATE TABLE ${ref('other')} (${quote('id')} INT, FOREIGN KEY (${quote('id')}) REFERENCES ${to === 'sqlite' ? quote('a') : ref('a')} (${quote('id')}))`, { split: false });

      expect((await copy(source, target)).conflicts).toEqual([{ type: 'table', name: 'a' }]);
      await expect(copy(source, target, { replace: ['table a'] })).rejects.toThrow('has a foreign key to it');
      expect((await tablesOf(target)).sort()).toEqual(['a', 'other']);
   });

   it('refuses a table with the name of a view', async () => {
      await run(source, 'CREATE TABLE $a (id INT PRIMARY KEY)');
      await target.client.raw(`CREATE VIEW ${quoted(target)}${quote('a')} (${quote('id')}) AS SELECT 1${to === 'firebird' ? ' FROM RDB$DATABASE' : ''}`, { split: false });
      await expect(copy(source, target, { replace: ['table a'] })).rejects.toThrow('is a view');
   });

   it('tells the row the destination refuses, without its values, and leaves nothing', async () => {
      await run(source, 'CREATE TABLE $first (id INT PRIMARY KEY, v VARCHAR(20))');
      await run(source, 'CREATE TABLE $second (id INT PRIMARY KEY, v VARCHAR(20))');
      await run(source, 'INSERT INTO $first VALUES (1, \'x\')');
      const values = Array.from({ length: 1200 }, (_, i) => `(${i + 1}, '${i === 777 ? 'secretvalue' : 'x'}')`);
      await run(source, `INSERT INTO $second VALUES ${values.join(', ')}`);

      // The preview was made when the text was shorter
      const params = await paramsOf(source, target);
      const { facts } = await previewCopy(source.client, target.client, params);
      const prepared = await prepareDataCopy(source.client, target.client, { ...params, facts });
      if (!('data' in prepared)) throw new Error('Conflicts');
      prepared.data.conversion.tables.find(({ source }) => source === 'second').columns.find(({ source }) => source === 'v').type = to === 'sqlite' || to === 'duckdb' ? 'INTEGER CHECK (v <> \'secretvalue\')' : 'VARCHAR(5)';
      const column = prepared.data.conversion.tables.find(({ source }) => source === 'second').columns.find(({ source }) => source === 'v');
      if (to === 'sqlite' || to === 'duckdb') column.type = 'VARCHAR(20) CHECK (length(v) < 6)';

      const messages: { type: string; payload: unknown }[] = [];
      await new Promise<void>(resolve => {
         const handler = createCopyTask({ send: message => messages.push(message), logError: () => null, onClosed: resolve });
         handler({ type: 'init', ...prepared.data });
      });
      const { type, payload } = messages.at(-1);
      expect(type).toBe('error');
      expect(payload).toContain('Table "second", row 778:');
      expect(payload).not.toContain('secretvalue');
      expect(await tablesOf(target)).toEqual([]);
   });

   it('explains a key that is not unique anymore', async () => {
      await run(source, `CREATE TABLE $names (id INT PRIMARY KEY, name VARCHAR(20)${from === 'mysql' ? ' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin' : ''}, CONSTRAINT uq_names UNIQUE (name))`);
      await run(source, 'INSERT INTO $names VALUES (1, \'Anna\'), (2, \'anna\')');
      const { type, error } = await copy(source, target);
      if (['mysql', 'mssql'].includes(to)) {
         expect(error).toContain('depends on the collation');
         expect(await tablesOf(target)).toEqual([]);
      }
      else expect({ type, error }).toEqual({ type: 'end', error: undefined });
   });
});

describe.runIf(!process.env.ANTARES_TEST_COPY_SOURCE).each(engines.filter(({ name }) => ['pg', 'mssql'].includes(name)))('row-level security of $name', engine => {
   it('is told as lost, only where it is in use', async () => {
      const source = await openPlace(engine, 'it_data_rls');
      const isPg = engine.name === 'pg';
      try {
         await source.reset();
         for (const table of ['closed', 'plain', 'unused']) await run(source, `CREATE TABLE $${table} (id INT)`);
         const statements = isPg
            ? ['CREATE POLICY p ON $closed USING (id = 1)', 'ALTER TABLE $closed ENABLE ROW LEVEL SECURITY', 'CREATE POLICY p ON $unused USING (id = 1)']
            : [
               'CREATE FUNCTION $visible (@id INT) RETURNS TABLE WITH SCHEMABINDING AS RETURN SELECT 1 AS ok WHERE @id = 1',
               'CREATE SECURITY POLICY $rule_on ADD FILTER PREDICATE @visible(id) ON $closed',
               'CREATE SECURITY POLICY $rule_off ADD FILTER PREDICATE @visible(id) ON $unused WITH (STATE = OFF)'
            ];
         for (const sql of statements) await source.client.raw(sql.replaceAll('$', quoted(source)).replaceAll('@visible', `${source.schema}.visible`), { split: false });

         const tables = ['closed', 'plain', 'unused'].map(table => ({ table, includeStructure: true, includeContent: true }));
         const { differences } = await previewFile(source.client, 'sqlite', { schema: source.schema, tables });
         expect(differences.filter(({ code }) => code === 'rowSecurityLost')).toEqual([{ code: 'rowSecurityLost', level: 'lossy', table: 'closed' }]);

         // The policies of PostgreSQL don't apply to the owner
         if (isPg) return;
         await run(source, 'INSERT INTO $closed VALUES (1), (2)');
         const file = path.join(os.tmpdir(), `antares-converted-rls-${process.pid}.sql`);
         const { type, error } = await exportFile(source, 'sqlite', file, {}, ['closed']);
         expect({ type, error }).toEqual({ type: 'error', error: expect.stringContaining('security policy') });
         expect(fs.existsSync(file)).toBe(false);
      }
      finally {
         if (!isPg) for (const name of ['rule_on', 'rule_off']) await run(source, `DROP SECURITY POLICY IF EXISTS $${name}`);
         if (!isPg) await run(source, 'DROP FUNCTION IF EXISTS $visible');
         await source.close();
      }
   });
});

describe.runIf(!process.env.ANTARES_TEST_COPY_SOURCE && engines.some(({ name }) => name === 'firebird'))('texts of Firebird without a character set', () => {
   const file = path.join(os.tmpdir(), `antares-converted-none-${process.pid}.sql`);
   let source: Place;
   beforeAll(async () => {
      source = await openPlace(engines.find(({ name }) => name === 'firebird'), 'it_none');
   });
   beforeEach(async () => {
      fs.rmSync(file, { force: true });
      await source.reset();
      await run(source, 'CREATE TABLE T (ID INTEGER, V VARCHAR(10) CHARACTER SET NONE, C CHAR(6) CHARACTER SET NONE, L VARCHAR(20000) CHARACTER SET NONE, B BLOB SUB_TYPE TEXT CHARACTER SET NONE)');
      await run(source, 'INSERT INTO T VALUES (1, \'è \uFFFD\', \'è\', \'日本\', \'😀\')');
      await run(source, 'INSERT INTO T VALUES (2, NULL, NULL, NULL, NULL)');
      // Longer than the buffers of the server, with characters across their ends
      const { client } = source;
      await client.raw(`EXECUTE BLOCK AS DECLARE B BLOB SUB_TYPE TEXT CHARACTER SET UTF8 = 'x'; DECLARE I INTEGER = 0;
         BEGIN WHILE (I < 30) DO BEGIN B = B || RPAD('', 7000, 'è日'); I = I + 1; END INSERT INTO T (ID, B) VALUES (3, :B); END`, { split: false });
   });
   afterAll(async () => {
      fs.rmSync(file, { force: true });
      await source?.close();
   });

   it('go as they are when they are UTF-8', async () => {
      const { type, error } = await exportFile(source, 'sqlite', file);
      expect({ type, error }).toEqual({ type: 'end', error: undefined });
      const text = fs.readFileSync(file, 'utf8');
      expect(text).toContain('(1, \'è \uFFFD\', \'è\', \'日本\', \'😀\')');
      expect(text).toContain(`x${'è日'.repeat(3500)}`);
      expect(text.match(/\uFFFD/g)).toHaveLength(1);
   });

   it.each(['V', 'C', 'L', 'B'])('are refused by the preview when they are not (%s)', async column => {
      await run(source, `INSERT INTO T (ID, ${column}) VALUES (4, x'61E962')`);
      await expect(exportFile(source, 'sqlite', file)).rejects.toThrow(new RegExp(`"T".*"${column}" \\(1 row\\)`));
      expect(fs.existsSync(file)).toBe(false);
   });

   it('stop the copy when they were changed after the preview', async () => {
      const tables = all(['T']).map(table => ({ ...table, includeDropStatement: true }));
      const { facts } = await previewFile(source.client, 'sqlite', { schema: source.schema, tables });
      const conversion = await prepareFile(source.client, { schema: source.schema, tables }, { client: 'sqlite', facts });
      await run(source, 'INSERT INTO T (ID, V) VALUES (4, x\'61E962\')');
      const { type, error } = await runTask(createExportTask, {
         client: { name: 'firebird', config: await source.client.getDbConfig() },
         tables,
         options: { schema: source.schema, tables, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes', conversion }
      });
      expect({ type, error }).toEqual({ type: 'error', error: expect.stringContaining('not valid UTF-8') });
      expect(fs.existsSync(file)).toBe(false);
   });
});

describe.runIf(!process.env.ANTARES_TEST_COPY_SOURCE && engines.some(({ name }) => name === 'pg'))('files for another engine', () => {
   const file = path.join(os.tmpdir(), `antares-converted-${process.pid}.sql`);
   let source: Place;
   beforeAll(async () => {
      source = await openPlace(engines.find(({ name }) => name === 'pg'), 'it_files');
   });
   beforeEach(async () => {
      fs.rmSync(file, { force: true });
      await source.reset();
   });
   afterAll(async () => {
      fs.rmSync(file, { force: true });
      await source?.close();
   });

   it.runIf(engines.some(({ name }) => name === 'sqlite'))('stops at a text that is not UTF-8, that would be changed', async () => {
      const from = await openPlace(engines.find(({ name }) => name === 'sqlite'), 'it_files_from');
      try {
         await from.reset();
         await run(from, 'CREATE TABLE $t (id INTEGER PRIMARY KEY, v TEXT)');
         await run(from, 'INSERT INTO $t VALUES (1, \'\uFFFD\'), (2, CAST(x\'61E962\' AS TEXT))');
         expect((await exportFile(from, 'pg', file)).error).toContain('Table "t", row 2, column "v": The text is not valid UTF-8');
         expect(fs.existsSync(file)).toBe(false);
      }
      finally {
         await from.close();
      }
   });

   it.runIf(engines.some(({ name }) => name === 'duckdb'))('writes the rows after the ones they refer to, where they are checked at once', async () => {
      const target = await openPlace(engines.find(({ name }) => name === 'duckdb'), 'it_files_to');
      try {
         await target.reset();
         await run(source, 'CREATE TABLE $tree (id INT PRIMARY KEY, parent_id INT REFERENCES $tree (id), v TEXT)');
         // From the leaves to the root, and three rows on their own
         await run(source, 'INSERT INTO $tree SELECT i, CASE WHEN i % 100 <> 0 THEN i + 1 END, \'x\' FROM generate_series(1, 1000) AS i');
         expect((await exportFile(source, 'duckdb', file)).error).toBeUndefined();
         expect(await importFile(target, file)).toEqual({ type: 'end', error: undefined, errors: [] });
         const { rows } = await target.client.raw('SELECT COUNT(*)::INT AS n, COUNT(parent_id)::INT AS children, SUM(id - parent_id)::INT AS total FROM it_files_to.tree');
         expect(rows).toEqual([{ n: 1000, children: 990, total: -990 }]);

         await run(source, 'UPDATE $tree SET parent_id = 500 WHERE id = 500');
         fs.rmSync(file); // It would be kept
         const { type, error } = await exportFile(source, 'duckdb', file);
         expect(type).toBe('error');
         expect(error).toContain('Table "tree": 100 rows refer to themselves');
         expect(fs.existsSync(file)).toBe(false);
      }
      finally {
         await target.close();
      }
   });

   it.each(engines.filter(({ name }) => ['mysql', 'maria', 'duckdb', 'mssql'].includes(name)))('creates its schema in $name', async engine => {
      await (await openPlace(engine, 'it_files_schema')).close(); // Not there yet
      const target = await openPlace(engine, 'it_files_schema');
      try {
         await run(source, 'CREATE TABLE $a (id INT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, v TEXT)');
         // A line with the separator of the batches, and what ends a statement
         await run(source, 'INSERT INTO $a (v) VALUES (E\'one\nGO\ntwo; -- three\')');
         await exportFile(source, engine.name, file, { includeSchema: true, targetSchema: 'it_files_schema' });
         const { schemas } = await readScriptSchemas(target.client, engine.name, file);
         expect(schemas).toEqual(['it_files_schema']);
         const result = await runTask(createImportTask as never, {
            dbConfig: await target.client.getDbConfig(),
            options: { uid: 'dst', type: engine.name, file, destination: 'file', schema: '', skipSchemas: [], writtenSchemas: schemas }
         });
         expect(result).toEqual({ type: 'end', error: undefined, errors: [] });
         expect((await readRows(target, 'a')).rows).toEqual([{ id: '1', v: 'one\nGO\ntwo; -- three' }]);
      }
      finally {
         await target.close();
      }
   });

   it('leaves no file when it stops', async () => {
      await run(source, 'CREATE TABLE $big (id INT PRIMARY KEY, v TEXT)');
      await run(source, 'INSERT INTO $big SELECT i, repeat(\'x\', 100) FROM generate_series(1, 200000) AS i');
      let messages = 0;
      const { type } = await exportFile(source, 'mysql', file, {}, undefined, (type, cancel) => {
         if (type === 'export-progress' && ++messages === 3) cancel();
      });
      expect(type).toBe('cancel');
      expect(fs.existsSync(file)).toBe(false);
   });

   it('refuses the rows without their table, and what is still to solve', async () => {
      await run(source, 'CREATE TABLE $a (id INT PRIMARY KEY, day DATE NOT NULL)');
      await run(source, 'INSERT INTO $a VALUES (1, \'infinity\')');
      const tables = [{ table: 'a', includeStructure: false, includeContent: true }];
      await expect(previewFile(source.client, 'mysql', { schema: source.schema, tables })).rejects.toThrow('only with its structure');
      await expect(exportFile(source, 'mysql', file)).rejects.toThrow('has to be solved');
      expect(fs.existsSync(file)).toBe(false);
   });
});

describe.runIf(!process.env.ANTARES_TEST_COPY_SOURCE && ['mysql', 'pg'].every(name => engines.some(engine => engine.name === name)))('rules of the values', () => {
   let source: Place;
   let target: Place;
   beforeAll(async () => {
      source = await openPlace(engines.find(({ name }) => name === 'mysql'), 'it_values');
      target = await openPlace(engines.find(({ name }) => name === 'pg'), 'it_values_to');
      await source.reset();
      await target.reset();
   });
   afterAll(async () => {
      await source?.close();
      await target?.close();
   });

   it('asks what to do with the null dates of a required column', async () => {
      await source.client.raw('SET SESSION sql_mode = \'\'', { tabUid: 'zero', autocommit: false });
      await source.client.raw('CREATE TABLE it_values.d (id INT PRIMARY KEY, day DATE NOT NULL, other DATE)', { tabUid: 'zero', autocommit: false });
      await source.client.raw('INSERT INTO it_values.d VALUES (1, \'0000-00-00\', \'0000-00-00\'), (2, \'2024-01-01\', NULL)', { tabUid: 'zero', autocommit: false });
      await source.client.commitTab('zero');

      const params = await paramsOf(source, target);
      const preview = await previewCopy(source.client, target.client, params);
      const unresolved = preview.differences.filter(({ level }) => level === 'unresolved');
      expect(unresolved).toMatchObject([{ code: 'invalidValues', column: 'day', count: 1, proposal: 'nullable' }]);
      await expect(copy(source, target)).rejects.toThrow('has to be solved');

      const choices = { solutions: { [unresolved[0].key]: '1970-01-01' } };
      expect((await copy(source, target, { choices })).error).toBeUndefined();
      expect((await run(target, 'SELECT id, day::text, other::text FROM $d ORDER BY id'))).toEqual([{ id: 1, day: '1970-01-01', other: null }, { id: 2, day: '2024-01-01', other: null }]);
   });

   it('tells which text has a character PostgreSQL can\'t save', async () => {
      await run(source, 'CREATE TABLE $z (id INT PRIMARY KEY, t VARCHAR(10))');
      await run(source, 'INSERT INTO $z VALUES (1, \'a\'), (2, \'a\\0b\')');
      const { error } = await copy(source, target, { tables: all(['z']) });
      expect(error).toContain('Table "z", row 2, column "t"');
   });
});

describe.runIf(!process.env.ANTARES_TEST_COPY_SOURCE && ['sqlite', 'pg'].every(name => engines.some(engine => engine.name === name)))('the infinities', () => {
   const places: Partial<Record<'pg' | 'sqlite', Place>> = {};
   beforeAll(async () => {
      for (const name of ['pg', 'sqlite'] as const) places[name] = await openPlace(engines.find(engine => engine.name === name), `it_infinities_${name}`);
   });
   beforeEach(async () => {
      for (const place of Object.values(places)) await place.reset();
   });
   afterAll(async () => {
      for (const place of Object.values(places)) await place.close();
   });

   // SQLite reads and writes them as 9e999. To SQLite they become NULL, as the preview tells
   it('of SQLite stay numbers in PostgreSQL', async () => {
      await run(places.sqlite, 'CREATE TABLE $i (id INT PRIMARY KEY, a DOUBLE PRECISION, b DOUBLE PRECISION)');
      await run(places.sqlite, 'INSERT INTO $i VALUES (1, 9e999, -9e999)');
      expect((await copy(places.sqlite, places.pg)).error).toBeUndefined();
      expect(await run(places.pg, 'SELECT a::text, b::text FROM $i')).toEqual([{ a: 'Infinity', b: '-Infinity' }]);
   });
});
