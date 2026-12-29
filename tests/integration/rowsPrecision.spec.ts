/**
 * Values with all the digits of their type, exported as SQL INSERT (all the rows, and the ones of the grid) and inserted
 * again: the text the server gives of them must be the same. The rows are compared by the server, never as JS numbers.
 */
import { formatRows } from 'common/libs/exportRows';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { EngineName, getTestEngines } from './helpers/engines';

const TABLE = 'it_rows_precision';
const DIGITS = '12345678901234567890.0123456789';
const JSON_TEXT = '\'{"id": 76561198012345679, "n": 0.12345678901234567890}\'';

/** Type of the column and SQL of its value */
const cases: Record<EngineName, [string, string][]> = {
   mysql: [
      ['BIGINT', '9223372036854775807'], ['BIGINT UNSIGNED', '18446744073709551615'], ['DECIMAL(30,10)', DIGITS],
      ['DOUBLE', '0.1234567890123456'], ['FLOAT', '0.1'], ['TIME(6)', '\'10:30:00.123456\''], ['JSON', JSON_TEXT]
   ],
   maria: [
      ['BIGINT', '9223372036854775807'], ['BIGINT UNSIGNED', '18446744073709551615'], ['DECIMAL(30,10)', DIGITS],
      ['DOUBLE', '0.1234567890123456'], ['FLOAT', '0.1'], ['TIME(6)', '\'10:30:00.123456\''], ['JSON', JSON_TEXT]
   ],
   pg: [
      ['BIGINT', '9223372036854775807'], ['NUMERIC(30,10)', DIGITS], ['NUMERIC', `${DIGITS}0123456789`], ['MONEY', '\'92233720368547758.07\'::money'],
      ['DOUBLE PRECISION', '0.1234567890123456'], ['REAL', '0.1'],
      ['NUMERIC', '\'NaN\''], ['DOUBLE PRECISION', '\'NaN\''], ['DOUBLE PRECISION', '\'-Infinity\''], ['TIME(6)', '\'10:30:00.123456\''], ['TIME WITH TIME ZONE', '\'10:30:00.123456+05:30\''],
      ['INTERVAL', '\'1 day 00:00:00.123456\''], ['JSON', JSON_TEXT], ['JSONB', JSON_TEXT],
      ['BIGINT[]', 'ARRAY[9223372036854775807]'], ['NUMERIC(30,10)[]', `ARRAY[${DIGITS}]`], ['DOUBLE PRECISION[]', 'ARRAY[0.1234567890123456]']
   ],
   sqlite: [['INTEGER', '9223372036854775807'], ['BIGINT', '9223372036854775807'], ['REAL', '0.1234567890123456'], ['REAL', '-9e999'], ['REAL', '\'1 or 2\''], ['DECIMAL(30,10)', '0.1234567890123456'], ['TEXT', `'${DIGITS}'`]],
   firebird: [
      ['BIGINT', '9223372036854775807'], ['DECIMAL(18,4)', '12345678901234.5678'], ['NUMERIC(18,18)', '1.234567890123456789'],
      ['DOUBLE PRECISION', '0.1234567890123456'], ['FLOAT', '0.1'], ['TIME', '\'10:30:00.1234\'']
   ],
   mssql: [
      ['BIGINT', '9223372036854775807'], ['DECIMAL(30,10)', DIGITS], ['NUMERIC(38,18)', '12345678901234567890.012345678901234567'], ['MONEY', '922337203685477.5807'],
      ['SMALLMONEY', '214748.3647'], ['FLOAT', '0.1234567890123456'], ['REAL', '0.1'], ['TIME(7)', '\'10:30:00.1234567\'']
   ],
   duckdb: [
      ['BIGINT', '9223372036854775807'], ['UBIGINT', '18446744073709551615'], ['HUGEINT', '170141183460469231731687303715884105727'],
      ['DECIMAL(30,10)', DIGITS], ['DOUBLE', '0.1234567890123456'], ['FLOAT', '0.1'], ['DOUBLE', '\'NaN\''], ['DOUBLE', '\'-Infinity\''], ['TIME', '\'10:30:00.123456\''],
      ['TIMESTAMP_NS', '\'2024-05-01 10:30:00.123456789\''], ['JSON', JSON_TEXT], ['BIGINT[]', '[9223372036854775807]'], ['DECIMAL(30,10)[]', `[${DIGITS}]`]
   ]
};

/** Digits still lost, or a file the server refuses: `it.fails` tells when one is fixed */
const knownBugs: Partial<Record<EngineName, string[]>> = {
   // JSON is parsed by the driver
   mysql: ['JSON'],
   maria: ['JSON'],
   pg: ['JSON', 'JSONB'],
   // The driver reads a TIME with milliseconds
   firebird: ['TIME'],
   // The driver reads them as JS numbers: the grid shows the wrong digits too
   mssql: ['DECIMAL(30,10)', 'NUMERIC(38,18)', 'MONEY']
};

/** Exact text of a value, by the server */
const textOf: Record<EngineName, (column: string, type: string) => string> = {
   mysql: column => `CAST(${column} AS CHAR)`,
   maria: column => `CAST(${column} AS CHAR)`,
   pg: column => `${column}::text`,
   sqlite: column => `typeof(${column}) || ' ' || printf('%!.17g', ${column}) || ' ' || ${column}`,
   firebird: column => `CAST(${column} AS VARCHAR(80))`,
   mssql: (column, type) => /^(FLOAT|REAL)$/.test(type) ? `CONVERT(VARCHAR(80), ${column}, 3)` : /MONEY$/.test(type) ? `CONVERT(VARCHAR(80), ${column}, 2)` : `CONVERT(VARCHAR(80), ${column})`,
   duckdb: column => `${column}::VARCHAR`
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-precision-'));
afterAll(() => {
   fs.rmSync(dir, { recursive: true, force: true });
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} precision of the values in the SQL`, () => {
      const { name, schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const ipc = fakeIpc();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const run = (sql: string) => client.raw(sql, { schema, split: false });

      beforeAll(async () => {
         client = await engine.connect();
         tables({ conn: client }, ipc.ipc, new TaskRegistry());
         await run(`DROP TABLE ${table()}`).catch((): null => null);
      });

      afterAll(async () => {
         await client?.destroy();
      });

      for (const [i, [type, value]] of cases[name].entries()) {
         const test = knownBugs[name]?.includes(type) ? it.fails : it;
         test(`${type} ${value}`, async () => {
            const text = async () => (await run(`SELECT ${textOf[name](q('v'), type)} AS ${q('t')} FROM ${table()}`)).rows.map((row: { t: string }) => row.t);

            await run(`CREATE TABLE ${table()} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('v')} ${type})`);
            try {
               await run(`INSERT INTO ${table()} (${q('id')}, ${q('v')}) VALUES (1, ${value})`);
               const before = await text();
               expect(before).toHaveLength(1);

               const file = path.join(dir, `${name}-${i}.sql`);
               const exported = await ipc.invoke('export-rows', {
                  uid: 'conn',
                  file,
                  overwrite: true,
                  schema,
                  tabUid: `it-precision-${i}`,
                  taskId: `it-precision-${i}`,
                  source: { type: 'table', schema, table: TABLE, sortParams: { field: 'id', dir: 'asc' } },
                  format: 'sql',
                  table: TABLE
               });
               expect(exported).toEqual({ status: 'success', response: 1 });
               const { rows, fields } = await client.raw(`SELECT * FROM ${table()}`, { schema, details: true });
               const grid = formatRows({
                  type: 'sql', content: rows, table: TABLE, client: name, fields: Object.fromEntries(fields.map((field: { name: string }) => [field.name, field]))
               });

               const after: Record<string, unknown> = {};
               for (const [from, sql] of [['all the rows', fs.readFileSync(file, 'utf8')], ['grid', grid]]) {
                  await run(`DELETE FROM ${table()}`);
                  after[from] = await run(sql.replace(/;$/, '')).then(text, (err: Error) => `${err.message} in ${sql}`);
               }
               expect(after).toEqual({ 'all the rows': before, grid: before });
            }
            finally {
               await run(`DROP TABLE ${table()}`);
            }
         }, 60000);
      }
   });
}
