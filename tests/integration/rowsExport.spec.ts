/**
 * All the rows of a table of every engine to CSV, JSON and SQL INSERT through the real IPC handler, written in blocks:
 * the same file the grid writes for the same rows. Cancelled, it leaves no file.
 */
import customizations from 'common/customizations';
import { formatRows } from 'common/libs/exportRows';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { EngineName, getTestEngines } from './helpers/engines';

const TABLE = 'it_rows_export';
const ROWS = 2500;

const ddl: Record<EngineName, string[]> = {
   mysql: ['INT', 'VARCHAR(50)', 'DECIMAL(10,2)', 'DATETIME'],
   maria: ['INT', 'VARCHAR(50)', 'DECIMAL(10,2)', 'DATETIME'],
   pg: ['INTEGER', 'VARCHAR(50)', 'NUMERIC(10,2)', 'TIMESTAMP'],
   sqlite: ['INTEGER', 'TEXT', 'NUMERIC', 'DATETIME'],
   firebird: ['INTEGER', 'VARCHAR(50)', 'DECIMAL(10,2)', 'TIMESTAMP'],
   mssql: ['INT', 'NVARCHAR(50)', 'DECIMAL(10,2)', 'DATETIME2'],
   duckdb: ['INTEGER', 'VARCHAR', 'DECIMAL(10,2)', 'TIMESTAMP']
};
const names = ['id', 'name', 'price', 'created'];

const FRACTIONS_TABLE = 'it_rows_fractions';
/** Dates with a fraction of seconds: its digits are not always in what the driver tells of a column */
const datesWithFraction: Record<EngineName, string[]> = {
   mysql: ['DATETIME(6)', 'TIMESTAMP(6)'],
   maria: ['DATETIME(6)', 'TIMESTAMP(6)'],
   pg: ['TIMESTAMP'],
   sqlite: ['DATETIME'],
   firebird: ['TIMESTAMP'],
   mssql: ['DATETIME2', 'DATETIME', 'SMALLDATETIME'],
   duckdb: ['TIMESTAMP']
};

const ZONED_TABLE = 'it_rows_zoned';
/** Types whose values are read with their UTC offset; SQLite has only texts */
const zonedTypes: Partial<Record<EngineName, string>> = {
   pg: 'TIMESTAMP WITH TIME ZONE',
   sqlite: 'DATETIME',
   firebird: 'TIMESTAMP WITH TIME ZONE',
   mssql: 'DATETIMEOFFSET',
   duckdb: 'TIMESTAMP WITH TIME ZONE'
};

let dir: string;
beforeAll(() => {
   dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-rows-'));
});
afterAll(() => {
   fs.rmSync(dir, { recursive: true, force: true });
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} export of all the rows`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const tasks = new TaskRegistry();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const source = { type: 'table', schema, table: TABLE, sortParams: { field: 'id', dir: 'asc' } };
      const params = (format: string, file: string, taskId: string) => ({ uid, file, overwrite: true, schema, tabUid: `it-rows-${taskId}`, taskId, source, format, table: TABLE });
      /** What the grid writes, with all the rows in memory */
      const expected = async (type: 'csv' | 'json' | 'sql') => {
         const { rows, fields } = await client.raw(`SELECT * FROM ${table()} ORDER BY ${q('id')}`, { schema });
         const info = Object.fromEntries(fields.map((field: { name: string; type: string; length: number }) => [field.name, { type: field.type, datePrecision: field.length }]));
         return formatRows({ type, content: rows, table: TABLE, client: engine.name, fields: info });
      };

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, tasks);
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${table()} (${names.map((n, i) => `${q(n)} ${ddl[engine.name][i]}${i === 0 ? ' NOT NULL PRIMARY KEY' : ''}`).join(', ')})`);
         const values = Array.from({ length: ROWS }, (_, i) => {
            const id = i + 1;
            if (id % 9 === 0) return `(${id}, NULL, NULL, NULL)`;
            return `(${id}, ${client.dialect.quoteString(`it's "${id}"; ok`)}, ${id}.50, ${client.dialect.quoteString('2024-05-01 10:30:00')})`;
         });
         const insert = `INSERT INTO ${table()} (${names.map(q).join(', ')}) VALUES `;
         const statements = client.dialect.multiRowInsert
            ? Array.from({ length: Math.ceil(ROWS / 500) }, (_, i) => insert + values.slice(i * 500, (i + 1) * 500).join(', '))
            : client.dialect.statementBlocks(values.map(value => insert + value));
         for (const sql of statements) await client.raw(sql, { split: false });
      }, 120000);

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it.each(['csv', 'json', 'sql'] as const)('writes %s as the grid does, block by block', async (format) => {
         const file = path.join(dir, `${engine.name}.${format}`);
         const result = await ipc.invoke('export-rows', params(format, file, format));
         expect(result).toEqual({ status: 'success', response: ROWS });
         expect(tasks.get(format)).toMatchObject({ status: 'completed', kind: 'export-rows', progress: { rows: ROWS } });
         expect(fs.readFileSync(file, 'utf8')).toBe(await expected(format));
      }, 120000);

      it.each(datesWithFraction[engine.name])('keeps the fraction of the seconds in the SQL (%s)', async type => {
         const name = engine.name === 'firebird' ? q(FRACTIONS_TABLE) : `${q(schema)}.${q(FRACTIONS_TABLE)}`;
         // The first block of rows has none
         const fractions = engine.name === 'mssql' && type !== 'DATETIME2' ? (type === 'DATETIME' ? ['.123', '.05'] : []) : ['.1234', '.05'];
         const dates = [...Array.from({ length: 1200 }, () => ''), ...fractions].map(fraction => `2024-05-01 10:30:00${fraction}`);
         const inserts = dates.map((date, i) => `INSERT INTO ${name} (${q('id')}, ${q('created')}) VALUES (${i + 1}, ${client.dialect.quoteString(date)})`);
         const readDates = async () => (await client.raw(`SELECT * FROM ${name} ORDER BY ${q('id')}`, { schema })).rows.map((row: { created: unknown }) => row.created);

         await client.raw(`DROP TABLE ${name}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${name} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('created')} ${type})`);
         try {
            for (const sql of client.dialect.statementBlocks(inserts)) await client.raw(sql, { split: false });
            const before = await readDates();
            const file = path.join(dir, `${engine.name}-fractions.sql`);
            expect(await ipc.invoke('export-rows', { ...params('sql', file, `fractions-${type}`), source: { ...source, table: FRACTIONS_TABLE }, table: FRACTIONS_TABLE }))
               .toEqual({ status: 'success', response: dates.length });

            await client.raw(`DELETE FROM ${name}`);
            const written = fs.readFileSync(file, 'utf8').split('\n').map(sql => sql.replace(/;$/, ''));
            for (const sql of client.dialect.statementBlocks(written)) await client.raw(sql, { schema, split: false });
            expect(await readDates()).toEqual(before);
         }
         finally {
            await client.raw(`DROP TABLE ${name}`);
         }
      }, 120000);

      // Texts are compared too: where the client is in UTC (as in CI) a lost offset doesn't change the instant
      it.runIf(zonedTypes[engine.name])('keeps the instant of the dates with a time zone in the SQL', async ctx => {
         const name = engine.name === 'firebird' ? q(ZONED_TABLE) : `${q(schema)}.${q(ZONED_TABLE)}`;
         const read = () => client.raw(`SELECT * FROM ${name} ORDER BY ${q('id')}`, { schema, details: true });
         const run = async (statements: string[]) => {
            for (const sql of client.dialect.statementBlocks(statements)) await client.raw(sql, { schema, split: false });
         };

         await client.raw(`DROP TABLE ${name}`).catch((): null => null);
         try {
            await client.raw(`CREATE TABLE ${name} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('created')} ${zonedTypes[engine.name]})`);
         }
         catch (err) {
            if (engine.name === 'firebird') return ctx.skip(); // Firebird 3 doesn't have them
            throw err;
         }
         try {
            const dates = ['2024-05-01 10:30:00.1234+05:30', '2024-01-15 23:45:00-03:00', '2024-07-01 00:00:00+00:00'];
            await run(dates.map((date, i) => `INSERT INTO ${name} (${q('id')}, ${q('created')}) VALUES (${i + 1}, ${client.dialect.quoteString(date)})`));
            const before = await read();
            const texts = before.rows.map((row: { created: string }) => row.created);

            const file = path.join(dir, `${engine.name}-zoned.sql`);
            expect(await ipc.invoke('export-rows', { ...params('sql', file, 'zoned'), source: { ...source, table: ZONED_TABLE }, table: ZONED_TABLE }))
               .toEqual({ status: 'success', response: dates.length });
            const grid = formatRows({
               type: 'sql',
               content: before.rows,
               table: ZONED_TABLE,
               client: engine.name,
               fields: Object.fromEntries(before.fields.map((field: { name: string }) => [field.name, field]))
            });

            for (const written of [fs.readFileSync(file, 'utf8'), grid]) {
               for (const text of texts) expect(written).toContain(client.dialect.literals.dateTime(text));
               await client.raw(`DELETE FROM ${name}`);
               await run(written.split('\n').map(sql => sql.replace(/;$/, '')));
               expect((await read()).rows).toEqual(before.rows);
            }
         }
         finally {
            await client.raw(`DROP TABLE ${name}`);
         }
      }, 120000);

      it('cancelled, leaves no file', async () => {
         const file = path.join(dir, `${engine.name}-cancelled.csv`);
         const exporting = ipc.invoke('export-rows', params('csv', file, 'stop'));
         const cancelling = setInterval(() => {
            if (tasks.get('stop')?.progress.rows) tasks.cancel('stop');
         }, 1);
         const result = await exporting as { status: string };
         clearInterval(cancelling);
         if (result.status === 'success') return; // Finished before the cancel arrived: nothing to check
         expect(tasks.get('stop').status).toBe('cancelled');
         expect(fs.readdirSync(dir).filter(name => name.startsWith(`${engine.name}-cancelled`))).toEqual([]);
      });

      it('cancelled with manual commit, the tab keeps its changes not yet committed', async ({ skip }) => {
         // There an interrupted query aborts the transaction: the tab warns and rolls back
         if (customizations[engine.name].cancelAbortsTransaction) skip();
         const tabUid = 'it-rows-tx';
         const inTab = { autocommit: false, tabUid, schema };
         await client.raw(`UPDATE ${table()} SET ${q('name')} = 'changed' WHERE ${q('id')} = 1`, inTab);

         const file = path.join(dir, `${engine.name}-tx.csv`);
         // The result of a query tab, run again in its transaction
         const query = { type: 'query', query: `SELECT * FROM ${table()} ORDER BY ${q('id')}` };
         const exporting = ipc.invoke('export-rows', { ...params('csv', file, 'tx'), source: query, tabUid, autocommit: false });
         const cancelling = setInterval(() => {
            if (tasks.get('tx')?.progress.rows) tasks.cancel('tx');
         }, 1);
         await exporting;
         clearInterval(cancelling);

         try {
            const { rows } = await client.raw(`SELECT ${q('name')} AS name FROM ${table()} WHERE ${q('id')} = 1`, inTab);
            expect(rows[0].name ?? rows[0].NAME).toBe('changed');
         }
         finally {
            await client.rollbackTab(tabUid).catch((): null => null);
            client.destroyConnectionToCommit(tabUid);
         }
      }, 120000);
   });
}
