/** Rows with JSON or arrays, changed and deleted in a table without a key through the real IPC handlers */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { unproxifyRows } from '../../src/renderer/libs/unproxify';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_rows_without_key';

/** Type of the column, value of the row to find, value of another row */
const CASES: [string, string, string][] = [
   ['jsonb', '{"a": 1, "b": ["x y", null], "price": 1.50}', '{"a": 1}'],
   ['jsonb', '["a", [1, {}]]', '["a"]'],
   ['jsonb', '[]', '{}'],
   ['json', '{ "a":  "it\'s \\"q\\" \\n" }', '{"a": 1}'],
   ['text[]', '{"a b",NULL,"NULL","","q\\"\\\\","x,{y}"}', '{a}'],
   ['text[]', '{{a,b},{c,d}}', '{a,b,c,d}'],
   ['integer[]', '{1,2,NULL}', '{1,2}'],
   ['bigint[]', '{9007199254740993,1}', '{9007199254740992,1}'],
   ['numeric[]', '{1.50,2}', '{1.5,3}'],
   ['double precision[]', '{1.5,1e21,0.0000001}', '{1.5}'],
   ['double precision[]', '{1.5,NaN,-Infinity}', '{1.5,NULL,NULL}'],
   ['double precision', 'NaN', '0'],
   ['real[]', '{0.1,0.00001}', '{0.1}'],
   ['boolean[]', '{t,f,NULL}', '{t}'],
   ['timestamp[]', '{"2024-01-02 03:04:05.123456"}', '{"2024-01-02 03:04:05.123457"}'],
   ['jsonb[]', '{"{\\"a\\": 1}"}', '{"{\\"a\\": 2}"}'],
   ['text[]', '{}', '{NULL}'],
   ['point', '(1.5,-2)', '(1.5,2)'],
   ['point', '(1e30,NaN)', '(1e30,0)'],
   // The other one has the same area: they are equal for the = of circles
   ['circle', '<(1,2),3.5>', '<(5,5),3.5>'],
   ['circle[]', '{"<(1,2),3.5>"}', '{"<(5,5),3.5>"}'],
   // The same area
   ['box', '(2,2),(0,0)', '(4,1),(0,0)'],
   ['box[]', '{(2,2),(0,0);(1,1),(0,0)}', '{(4,1),(0,0);(1,1),(0,0)}'],
   // The same number of points
   ['path', '[(0,0),(1,1)]', '[(0,0),(5,1e30)]'],
   ['path', '((0,0),(1,1))', '[(0,0),(1,1)]'],
   ['polygon', '((0,0),(1,1),(2,0))', '((0,0),(1,1),(2,-Infinity))'],
   ['lseg', '[(0,0),(1,1)]', '[(0,0),(1,1.0000001)]'],
   ['line', '{1,2,3}', '{2,4,6}'],
   ['text', '(1,2)', '(1, 2)'],
   ['character(8)', '(1,2)', '(1,3)'],
   ['int4range', '[1,5)', '[1,6)'],
   ['point[]', '{"(1,2)",NULL,"(0.1,1e-7)"}', '{"(1,2)",NULL,"(0.1,0)"}'],
   ['jsonb', '{"x": 1, "y": 2.50}', '{"x": 1, "y": 2}'],
   ['json', '{"x": 1, "y": 2, "radius":  3}', '{"x": 1, "y": 2}'],
   ['jsonb', '[{"x": 1, "y": 2}]', '["(1,2)"]'],
   ['jsonb[]', '{"{\\"x\\": 1, \\"y\\": 2}"}', '{"\\"(1,2)\\""}']
];

for (const engine of getTestEngines().filter(e => e.name === 'pg')) {
   describe.sequential(`${engine.name} rows without a key`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const table = () => `${client.dialect.quoteIdentifier(schema)}.${client.dialect.quoteIdentifier(TABLE)}`;
      const params = { uid, schema, table: TABLE };
      const cell = { field: 'note', type: 'VARCHAR' };

      const readRows = async (): Promise<{ note: string }[]> => (await client.raw(`SELECT * FROM ${table()} ORDER BY v IS NULL`, { schema })).rows;
      /** What the server has in the rows with a note */
      const stored = async (note: string) => (await client.raw(`SELECT CAST(v AS TEXT) AS stored FROM ${table()} WHERE note = '${note}'`)).rows.map((row: { stored: string }) => row.stored);

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE IF EXISTS ${table()}`);
            await client.destroy();
         }
      });

      it.each(CASES)('are found by a value of type %s: %s', async (type, value, other) => {
         await client.raw(`DROP TABLE IF EXISTS ${table()}`);
         await client.raw(`CREATE TABLE ${table()} (v ${type}, note VARCHAR(10))`);
         await client.raw(`INSERT INTO ${table()} VALUES (${client.dialect.quoteString(value)}, 'old')`);
         const [text] = await stored('old');
         await client.raw(`INSERT INTO ${table()} VALUES (${client.dialect.quoteString(other)}, 'old'), (NULL, 'old')`);
         const others = (await stored('old')).filter((v: string) => v !== text);
         expect(others).toHaveLength(2);
         const find = async (note: string) => unproxifyRows((await readRows()).find(row => row.note === note));

         expect(await ipc.invoke('update-table-rows', { ...params, rows: [{ id: null, orgRow: unproxifyRows((await readRows())[0]), cells: [{ ...cell, content: 'saved' }] }] })).toMatchObject({ status: 'success' });
         expect(await stored('saved')).toEqual([text]);

         const row = await find('saved');
         expect(await ipc.invoke('update-table-cell', { ...params, ...cell, id: null, content: 'cell', row, orgRow: { ...row } })).toMatchObject({ status: 'success' });
         expect(await stored('cell')).toEqual([text]);

         expect(await ipc.invoke('delete-table-rows', { ...params, rows: [await find('cell')] })).toMatchObject({ status: 'success' });
         expect(await stored('cell')).toEqual([]);
         expect(await stored('old')).toEqual(others);
      });
   });
}
