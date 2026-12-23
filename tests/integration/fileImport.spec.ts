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

      it('imports numbers with the decimal comma and dates of another format as the preview shows them', async () => {
         const typed = engine.name === 'firebird' ? q('IT_FILE_TYPED') : `${q(schema)}.${q('it_file_typed')}`;
         await client.raw(`DROP TABLE ${typed}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${typed} (${q('id')} ${types.int} NOT NULL PRIMARY KEY, ${q('price')} DECIMAL(10,2), ${q('day')} DATE)`);
         const file = path.join(dir, `typed-${engine.name}.csv`);
         fs.writeFileSync(file, 'id;price;day\n1;1.234,50;31/12/2024\n2;2,30;01/02/2025\n');
         const column = (name: string) => ({ group: 'file', method: '', params: { column: name }, value: null as unknown, length: 0 });
         try {
            const result = await ipc.invoke('import-table-file', {
               uid,
               schema,
               table: engine.name === 'firebird' ? 'IT_FILE_TYPED' : 'it_file_typed',
               locale: 'en',
               fields: { id: types.int, price: 'DECIMAL', day: 'DATE' },
               row: { id: column('id'), price: column('price'), day: column('day') },
               file: { file },
               taskId: 'typed'
            });
            expect(result).toEqual({ status: 'success', response: 2 });
            const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${typed} WHERE (${q('id')} = 1 AND ${q('price')} = 1234.5 AND ${q('day')} = ${client.dialect.dateTimeLiteral('2024-12-31')}) OR (${q('id')} = 2 AND ${q('price')} = 2.3 AND ${q('day')} = ${client.dialect.dateTimeLiteral('2025-02-01')})`, { schema });
            expect(Number(Object.values(rows[0])[0])).toBe(2);
         }
         finally {
            await client.raw(`DROP TABLE ${typed}`).catch((): null => null);
         }
      });

      it('empty cells as empty text into a text column NOT NULL, when asked', async () => {
         const name = engine.name === 'firebird' ? 'IT_FILE_EMPTY' : 'it_file_empty';
         const target = engine.name === 'firebird' ? q(name) : `${q(schema)}.${q(name)}`;
         await client.raw(`DROP TABLE ${target}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${target} (${q('id')} ${types.int} NOT NULL PRIMARY KEY, ${q('code')} VARCHAR(10) NOT NULL, ${q('n')} ${types.int})`);
         const file = path.join(dir, `empty-${engine.name}.csv`);
         fs.writeFileSync(file, 'id,code,n\n1,,\n2,B,5\n');
         const column = (column: string) => ({ group: 'file', method: '', params: { column }, value: null as unknown, length: 0 });
         const importing = (options?: object) => ipc.invoke('import-table-file', {
            uid,
            schema,
            table: name,
            locale: 'en',
            fields: { id: types.int, code: 'VARCHAR', n: types.int },
            row: { id: column('id'), code: column('code'), n: column('n') },
            file: { file, options },
            taskId: `empty-${options ? 'text' : 'null'}`
         }) as Promise<{ status: string }>;
         try {
            expect((await importing()).status).toBe('error');
            expect(await importing({ encoding: 'utf-8', decimal: '.', emptyCells: 'text' })).toEqual({ status: 'success', response: 2 });
            const { rows } = await client.raw(`SELECT COUNT(*) AS c FROM ${target} WHERE ${q('id')} = 1 AND ${q('code')} = '' AND ${q('n')} IS NULL`, { schema });
            expect(Number(Object.values(rows[0])[0])).toBe(1);
         }
         finally {
            await client.raw(`DROP TABLE ${target}`).catch((): null => null);
         }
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
