/**
 * Rows of a file imported into a table of every engine through the real IPC handler: a background task in one
 * transaction, undone at the first error or when cancelled.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { dataFileReader } from '../../src/main/libs/dataImport/DataFileReader';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_file_import';
const ROWS = 100000;

let dir: string;
let bigFile: string;
beforeAll(() => {
   dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-import-'));
   bigFile = path.join(dir, 'people.csv');
   const lines = Array.from({ length: ROWS }, (_, i) => `${i},Person ${i},${i % 7 ? (i % 90) : ''}`);
   fs.writeFileSync(bigFile, ['ID,Full Name,age', ...lines].join('\n'));
});
afterAll(async () => {
   await dataFileReader.close();
   fs.rmSync(dir, { recursive: true, force: true });
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} file import`, () => {
      const { schema, types } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const tasks = new TaskRegistry();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const count = async () => {
         const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${table()}`, { schema });
         return Number(Object.values(rows[0])[0]);
      };

      const params = (file: string) => ({
         uid,
         schema,
         table: TABLE,
         locale: 'en',
         fields: { id: types.int, name: types.varchar, age: types.int, note: types.varchar },
         row: {
            id: { group: 'file', method: '', params: { column: 'ID' }, value: null as unknown, length: 0 },
            name: { group: 'file', method: '', params: { column: 'Full Name' }, value: null as unknown, length: 0 },
            age: { group: 'file', method: '', params: { column: 'age' }, value: null as unknown, length: 0 },
            note: { group: 'manual', method: '', params: {}, value: 'csv' as unknown, length: 0 }
         },
         file: { file }
      });

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, tasks);
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${table()} (${q('id')} ${types.int} NOT NULL PRIMARY KEY, ${q('name')} VARCHAR(40), ${q('age')} ${types.int}, ${q('note')} VARCHAR(10))`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it(`imports ${ROWS} rows as a task`, async () => {
         const result = await ipc.invoke('import-table-file', { ...params(bigFile), taskId: 'big' }) as { status: string; response: unknown };
         expect(result).toEqual({ status: 'success', response: ROWS });
         expect(await count()).toBe(ROWS);
         expect(tasks.get('big')).toMatchObject({ status: 'completed', kind: 'import-file', progress: { rows: ROWS, percentage: 100 } });
         const { rows } = await client.raw(`SELECT ${q('name')} AS n, ${q('age')} AS a, ${q('note')} AS t FROM ${table()} WHERE ${q('id')} = 7`, { schema });
         expect(Object.values(rows[0])).toEqual(['Person 7', null, 'csv']);
      }, 120000);

      it('an error undoes everything and says the row of the file', async () => {
         await client.raw(`DELETE FROM ${table()}`, { schema });
         const file = path.join(dir, `bad-${engine.name}.csv`);
         fs.writeFileSync(file, 'ID,Full Name,age\n1,A,1\n2,B,2\n2,C,3\n');
         const result = await ipc.invoke('import-table-file', { ...params(file), taskId: 'bad' }) as { status: string; response: string };
         expect(result.status).toBe('error');
         expect(result.response).toMatch(/rows? [1-3](–3)? of the file/i);
         expect(await count()).toBe(0);
         expect(tasks.get('bad').status).toBe('error');
      });

      it('cancelled: no rows', async () => {
         await client.raw(`DELETE FROM ${table()}`, { schema });
         const importing = ipc.invoke('import-table-file', { ...params(bigFile), taskId: 'stop' });
         const cancelling = setInterval(() => {
            if (tasks.get('stop')?.progress.rows) tasks.cancel('stop');
         }, 5);
         const result = await importing as { status: string };
         clearInterval(cancelling);
         expect(result.status).toBe('error');
         expect(tasks.get('stop').status).toBe('cancelled');
         expect(await count()).toBe(0);
      }, 120000);
   });
}

describe('one import at a time per connection', () => {
   it('refuses a second one', async () => {
      const tasks = new TaskRegistry();
      tasks.start({ kind: 'import-sql', uid: 'conn', schema: 's', busy: [] }, { cancel: () => undefined });
      const ipc = fakeIpc();
      tables({}, ipc.ipc, tasks);
      const result = await ipc.invoke('import-table-file', { uid: 'conn', schema: 's', table: 't', row: {}, fields: {}, locale: 'en', file: { file: 'x.csv' } }) as { status: string; response: string };
      expect(result).toEqual({ status: 'error', response: expect.stringMatching(/already running/) });
   });
});
