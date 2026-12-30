/** Bit strings of any length: shown bit by bit, and the same once exported as SQL INSERT and inserted again */
import { formatRows } from 'common/libs/exportRows';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { cellText } from '../../src/renderer/libs/cellText';
import { fakeIpc } from '../helpers/fakeIpc';
import { EngineName, getTestEngines } from './helpers/engines';

const TABLE = 'it_bit_strings';
const long = '1110111110111110111110111110111110111110111110111110111110111110';
/** Types and values. SQL Server has only BIT, that is a boolean, and DuckDB reads its BITSTRING as text */
const mysqlColumns = { 'BIT(1)': '1', 'BIT(3)': '011', 'BIT(17)': '11101111101111101', 'BIT(64)': long };
const columns: Partial<Record<EngineName, Record<string, string>>> = {
   mysql: mysqlColumns,
   maria: mysqlColumns,
   pg: { 'BIT(1)': '1', 'BIT(3)': '011', 'BIT(17)': '11101111101111101', 'BIT(64)': long, 'BIT VARYING(8)': '010', 'BIT VARYING': long + long }
};

for (const engine of getTestEngines().filter(e => columns[e.name])) {
   describe.sequential(`${engine.name} bit strings`, () => {
      const { schema } = engine;
      const types = Object.keys(columns[engine.name]);
      const values = Object.values(columns[engine.name]);
      const names = types.map((_, i) => `c${i}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const table = () => `${client.dialect.quoteIdentifier(schema)}.${client.dialect.quoteIdentifier(TABLE)}`;

      const read = async () => {
         const { rows, fields } = await client.raw(`SELECT * FROM ${table()}`, { schema, details: true });
         return { rows: structuredClone(rows), fields: Object.fromEntries(fields.map((field: { name: string }) => [field.name, field])) };
      };
      const shown = async () => {
         const { rows, fields } = await read();
         expect(rows).toHaveLength(1);
         return names.map(name => cellText(rows[0][name], fields[name]));
      };
      const insertAgain = async (sql: string) => {
         await client.raw(`DELETE FROM ${table()}`);
         await client.raw(sql, { schema });
      };

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
         await client.raw(`DROP TABLE IF EXISTS ${table()}`);
         await client.raw(`CREATE TABLE ${table()} (${types.map((type, i) => `${names[i]} ${type}`).join(', ')})`);
      });

      beforeEach(async () => {
         await insertAgain(`INSERT INTO ${table()} VALUES (${values.map(value => `b'${value}'`).join(', ')})`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('are shown bit by bit', async () => {
         expect(await shown()).toEqual(values);
      });

      it('are the same when the rows of the grid are inserted again', async () => {
         const { rows, fields } = await read();
         await insertAgain(formatRows({ type: 'sql', content: rows, table: TABLE, client: engine.name, fields }));
         expect(await shown()).toEqual(values);
      });

      it('are the same when all the rows are exported and inserted again', async () => {
         const file = path.join(os.tmpdir(), `antares-it-bits-${engine.name}-${process.pid}.sql`);
         try {
            expect(await ipc.invoke('export-rows', {
               uid, file, overwrite: true, schema, table: TABLE, tabUid: 'it-bits', taskId: 'bits', format: 'sql', source: { type: 'table', schema, table: TABLE }
            })).toEqual({ status: 'success', response: 1 });
            await insertAgain(fs.readFileSync(file, 'utf8'));
            expect(await shown()).toEqual(values);
         }
         finally {
            fs.rmSync(file, { force: true });
         }
      });
   });
}
