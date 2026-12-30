/**
 * What goes in must come out: every value goes through all the ways the app reads and writes the rows of a table, then
 * the text the server gives of it must be the same. Never compared as JS values, that would hide the lost digits.
 */
import customizations from 'common/customizations';
import { BINARY, BLOB } from 'common/fieldTypes';
import { binaryValue, bytesText } from 'common/libs/binaryValue';
import { formatRows } from 'common/libs/exportRows';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { dataFileReader } from '../../src/main/libs/dataImport/DataFileReader';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { formatCellValue } from '../../src/renderer/libs/cellText';
import { toRowChanges } from '../../src/renderer/libs/rowEdits';
import { unproxify } from '../../src/renderer/libs/unproxify';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';
import { knownValueBugs, ValueBug } from './helpers/knownValueBugs';
import { valueCases, valueText } from './helpers/valueCases';

const TABLE = 'it_value_integrity';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-integrity-'));
afterAll(async () => {
   await dataFileReader.close();
   fs.rmSync(dir, { recursive: true, force: true });
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} values, in and out`, () => {
      const { name, schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const run = (sql: string) => client.raw(sql, { schema, split: false });
      const invoke = async (channel: string, params: object) => {
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const result = await ipc.invoke(channel, { uid, schema, table: TABLE, ...params }) as any;
         if (result.status !== 'success') throw new Error(result.response);
         return result.response;
      };

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
         await run(`DROP TABLE ${table()}`).catch((): null => null);
      });

      afterAll(async () => {
         await client?.destroy();
      });

      for (const [i, [type, value]] of valueCases[name].entries()) {
         it(`${type} ${value}`, async () => {
            const text = async (id: number) => (await run(`SELECT ${valueText[name](q('v'), type)} AS ${q('t')} FROM ${table()} WHERE ${q('id')} = ${id}`)).rows[0]?.t;
            const reset = async () => {
               await run(`DELETE FROM ${table()}`);
               await run(`INSERT INTO ${table()} (${q('id')}, ${q('v')}, ${q('label')}) VALUES (1, ${value}, 'old')`);
            };

            await run(`CREATE TABLE ${table()} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('v')} ${type}, ${q('label')} VARCHAR(10))`);
            try {
               await reset();
               const before = await text(1);
               expect(before).toEqual(expect.any(String));
               const { rows: [row], fields } = structuredClone(await invoke('get-table-data', { limit: 10, page: 1 }));
               const field = fields.find((field: { name: string }) => field.name === 'v');
               // Bytes are given as the path of a file, everything else as the text of the cell
               const isBinary = [...BLOB, ...BINARY].includes(field.type);
               if (isBinary) fs.writeFileSync(path.join(dir, 'bytes.bin'), binaryValue(row.v));
               const shown = isBinary ? path.join(dir, 'bytes.bin') : String(formatCellValue(row.v, field.type, field.length));
               // eslint-disable-next-line @typescript-eslint/no-explicit-any
               const byKey: any = Object.fromEntries(fields.map((field: { name: string }) => [field.name, field]));
               /** The changes of a cell as the grid saves them */
               const save = (primary: string, row: Record<string, unknown>, key: string, type: string, content: unknown) => invoke('update-table-rows', unproxify({
                  primary, rows: [toRowChanges(row, { [key]: { type, content, original: row[key] } }, byKey)]
               }));

               const source = { type: 'table', schema, table: TABLE, sortParams: { field: 'id', dir: 'asc' } };
               const file = (format: string) => path.join(dir, `${name}-${i}.${format}`);
               const exportRows = (format: string) => invoke(format === 'parquet' ? 'export-parquet' : 'export-rows', {
                  source, file: file(format), format, overwrite: true, tabUid: `it-${format}-${i}`, taskId: `it-${format}-${i}`
               });
               const fileColumn = (column: string) => ({ group: 'file', method: '', params: { column }, value: null as unknown, length: 0 });
               const manual = (value: unknown) => ({ group: 'manual', method: '', params: {}, value, length: 0 });
               const types = { id: 'INTEGER', v: field.type };
               const fromFile = (format: string) => async () => {
                  await exportRows(format);
                  await run(`DELETE FROM ${table()}`);
                  await invoke('import-table-file', { locale: 'en', fields: types, row: { id: fileColumn('id'), v: fileColumn('v') }, file: { file: file(format), nestedAsJson: !!customizations[name].importTypes?.json }, taskId: `it-import-${format}-${i}` });
                  return await text(1);
               };

               const ways: Record<string, () => Promise<unknown>> = {
                  // The text of the cell saved again, as after an edit
                  edit: async () => {
                     await run(`INSERT INTO ${table()} (${q('id')}) VALUES (2)`);
                     await save('id', { id: 2, v: null, label: null }, 'v', field.type, shown);
                     return await text(2);
                  },
                  // The cell read from the table is changed only if it's still the same: every value must be told as such
                  replace: async () => {
                     await save('id', row, 'v', field.type, null);
                     const { rows: [{ n }] } = await run(`SELECT COUNT(*) AS ${q('n')} FROM ${table()} WHERE ${q('v')} IS NOT NULL`);
                     return Number(n) === 0 ? before : 'not changed';
                  },
                  // Another cell of a row found by its values, without a key
                  find: async () => {
                     await save(undefined, row, 'label', 'VARCHAR', 'new');
                     const { rows } = await run(`SELECT ${q('label')} AS ${q('t')} FROM ${table()}`);
                     return rows[0].t === 'new' ? await text(1) : 'row not found';
                  },
                  insert: async () => {
                     await invoke('insert-table-fake-rows', { locale: 'en', repeat: 1, fields: types, row: { id: manual(2), v: manual(shown) } });
                     return await text(2);
                  },
                  sql: async () => {
                     await exportRows('sql');
                     await run(`DELETE FROM ${table()}`);
                     await run(fs.readFileSync(file('sql'), 'utf8').replace(/;$/, ''));
                     return await text(1);
                  },
                  // The rows of the grid, with the types of the columns
                  grid: async () => {
                     const { rows, fields } = await client.raw(`SELECT * FROM ${table()}`, { schema, details: true });
                     const sql = formatRows({ type: 'sql', content: rows, table: TABLE, client: name, fields: Object.fromEntries(fields.map((field: { name: string }) => [field.name, field])) });
                     await run(`DELETE FROM ${table()}`);
                     await run(sql.replace(/;$/, ''));
                     return await text(1);
                  },
                  csv: fromFile('csv'),
                  json: fromFile('json'),
                  parquet: fromFile('parquet')
               };

               // An old MariaDB doesn't tell a JSON from a text: exported as a text, it comes back the same
               const isPlainText = name === 'maria' && type === 'JSON' && field.type !== 'JSON';
               const known = isPlainText ? {} : knownValueBugs[name]?.[`${type} ${value}`] ?? {};
               // The cells of these ones have no editor
               if (BINARY.includes(field.type)) ['edit', 'insert'].forEach(way => delete ways[way]);
               const found: ValueBug = {};
               const values: Record<string, unknown> = {};
               for (const way in ways) {
                  await reset();
                  const after = await ways[way]().catch(err => `Error: ${err.message}`);
                  if (after === before) continue;
                  // Nested in a JSON file, a JSON is indented with it
                  if (way === 'json' && /^JSON/.test(type) && typeof after === 'string' && after.replace(/\s/g, '') === before.replace(/\s/g, '')) continue;
                  values[way] = after;
                  (found[/^Error: |^row not found$/.test(String(after)) ? 'refused' : 'changed'] ??= []).push(way);
               }
               expect(found, JSON.stringify({ before, after: values }, null, 3)).toEqual(known);

               // Nothing reads these ones again: they must have the value of the grid
               await reset();
               for (const format of ['php', 'md']) await exportRows(format);
               const [php, md] = ['php', 'md'].map(format => fs.readFileSync(file(format), 'utf8'));
               const cell = row.v instanceof Uint8Array ? bytesText(row.v) : row.v;
               const phpValue = php.slice(php.indexOf('\'v\' => ') + 7, php.lastIndexOf(',\n\t\t\'label\''));
               const mdValue = md.split('\n')[2].replace(/^\| +1 \| /, '').replace(/ +\| old +\|$/, '');
               if (typeof cell === 'string') {
                  if (!/^JSON/.test(type)) expect(phpValue).toBe(`'${cell.replace(/[\\']/g, '\\$&')}'`);
                  expect(mdValue).toBe(cell.replaceAll('|', '\\|').replace(/\r\n|\r|\n/g, '<br>').trimEnd());
               }
               else if (typeof cell === 'number') expect([Number(phpValue), Number(mdValue)]).toEqual([cell, cell]);
            }
            finally {
               await run(`DROP TABLE ${table()}`);
            }
         }, 60000);
      }
   });
}
