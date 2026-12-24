/**
 * The same CSV makes a usable table on every engine: columns translated from the types DuckDB reads, then the rows,
 * through the real IPC handler. A failed import leaves no table behind.
 */
import customizations from 'common/customizations';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { dataFileReader } from '../../src/main/libs/dataImport/DataFileReader';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { proposeColumns } from '../../src/renderer/libs/tableFromImport';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_table_from_file';
const CSV = [
   'id,Full Name,price,active,born,created,note',
   '1,Anna,9.90,true,1990-01-31,2024-05-01 10:30:00,',
   '2,Bartolomeo,12.50,false,1985-12-01,2024-05-02 08:00:00,"long, with comma"',
   '3,Ciro,0.99,true,,2024-05-03 23:59:59,x'
].join('\n');

let dir: string;
let file: string;
beforeAll(() => {
   dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-newtable-'));
   file = path.join(dir, 'people.csv');
   fs.writeFileSync(file, CSV);
});
afterAll(async () => {
   await dataFileReader.close();
   fs.rmSync(dir, { recursive: true, force: true });
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} table from file`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const tasks = new TaskRegistry();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const types = customizations[engine.name as keyof typeof customizations].importTypes;

      const columns = async () => {
         const params = { file, nestedAsJson: !!types.json };
         const preview = await dataFileReader.preview(params);
         return proposeColumns(preview, await dataFileReader.textLengths(params), types)
            .map(({ fileColumn, name, type, length, scale }) => ({ fileColumn, name, type, length, scale }));
      };
      /** MySQL and MariaDB need an engine and a collation, as the dialog passes them */
      const tableOptions = async () => {
         if (!customizations[engine.name as keyof typeof customizations].engines) return {};
         const { rows } = await client.raw('SELECT @@collation_database AS c');
         return { engine: 'InnoDB', collation: rows[0].c, comment: '' };
      };

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, tasks);
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('creates the table and writes the rows', async () => {
         const result = await ipc.invoke('create-table-from-import', {
            uid,
            schema,
            table: TABLE,
            columns: await columns(),
            file: { file, nestedAsJson: !!types.json },
            tableOptions: await tableOptions(),
            locale: 'en',
            taskId: 'new'
         });
         expect(result).toEqual({ status: 'success', response: 3 });
         expect(tasks.get('new')).toMatchObject({ status: 'completed', kind: 'import-file' });

         const { rows } = await client.raw(`SELECT * FROM ${table()} ORDER BY ${q('id')}`, { schema });
         expect(rows).toHaveLength(3);
         const second = rows[1];
         expect(Number(second.id)).toBe(2);
         expect(second['Full Name']).toBe('Bartolomeo');
         expect(Number(second.price)).toBe(12.5);
         expect([false, 0, '0', 'false']).toContain(second.active);
         expect(second.note).toBe('long, with comma');
         expect(rows[2].born).toBeNull();
         expect(rows[0].note).toBeNull();
      });

      it('drops the table when the rows can\'t be written', async () => {
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         const narrow = (await columns()).map(column => column.name === 'Full Name' ? { ...column, length: 3 } : column);
         const result = await ipc.invoke('create-table-from-import', {
            uid,
            schema,
            table: TABLE,
            columns: narrow,
            file: { file, nestedAsJson: !!types.json },
            tableOptions: await tableOptions(),
            locale: 'en',
            taskId: 'narrow'
         }) as { status: string; response: string };

         if (narrow[1].length === 3 && engine.name !== 'sqlite' && engine.name !== 'duckdb') {
            expect(result.status).toBe('error');
            expect(result.response).toMatch(/row \d of the file/i);
            await expect(client.raw(`SELECT 1 FROM ${table()}`, { schema })).rejects.toThrow();
         }
      });
   });
}
