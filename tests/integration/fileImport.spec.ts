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
            const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${typed} WHERE (${q('id')} = 1 AND ${q('price')} = 1234.5 AND ${q('day')} = ${client.dialect.literals.dateTime('2024-12-31')}) OR (${q('id')} = 2 AND ${q('price')} = 2.3 AND ${q('day')} = ${client.dialect.literals.dateTime('2025-02-01')})`, { schema });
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

      /** Column numbered by the database that also takes the values given (SQL Server refuses them) */
      const autoId: Partial<Record<string, string>> = {
         mysql: 'INT AUTO_INCREMENT PRIMARY KEY',
         maria: 'INT AUTO_INCREMENT PRIMARY KEY',
         pg: 'SERIAL PRIMARY KEY',
         sqlite: 'INTEGER PRIMARY KEY AUTOINCREMENT',
         firebird: 'INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY',
         duckdb: 'INTEGER PRIMARY KEY DEFAULT nextval(\'it_file_ids_seq\')'
      };

      it.skipIf(!autoId[engine.name])('ids of the file: the next numbered row comes after them', async () => {
         const name = engine.name === 'firebird' ? 'IT_FILE_IDS' : 'it_file_ids';
         const target = engine.name === 'firebird' ? q(name) : `${q(schema)}.${q(name)}`;
         const sequence = `${q(schema)}.${q('it_file_ids_seq')}`;
         await client.raw(`DROP TABLE ${target}`).catch((): null => null);
         if (engine.name === 'duckdb') {
            await client.raw(`DROP SEQUENCE ${sequence}`).catch((): null => null);
            await client.raw(`CREATE SEQUENCE ${sequence}`);
         }
         await client.raw(`CREATE TABLE ${target} (${q('id')} ${autoId[engine.name].replace('\'it_file_ids_seq\'', `'${schema}.it_file_ids_seq'`)}, ${q('code')} VARCHAR(10))`);
         const file = path.join(dir, `ids-${engine.name}.csv`);
         fs.writeFileSync(file, 'id,code\n1,A\n2,B\n3,C\n');
         const column = (column: string) => ({ group: 'file', method: '', params: { column }, value: null as unknown, length: 0 });
         try {
            expect(await ipc.invoke('import-table-file', {
               uid,
               schema,
               table: name,
               locale: 'en',
               fields: { id: types.int, code: 'VARCHAR' },
               row: { id: column('id'), code: column('code') },
               file: { file },
               taskId: 'ids'
            })).toEqual({ status: 'success', response: 3 });
            await client.raw(`INSERT INTO ${target} (${q('code')}) VALUES ('D')`, { schema });
            const { rows } = await client.raw(`SELECT ${q('id')} AS id FROM ${target} WHERE ${q('code')} = 'D'`, { schema });
            expect(Number(Object.values(rows[0])[0])).toBe(4);
         }
         finally {
            await client.raw(`DROP TABLE ${target}`).catch((): null => null);
            if (engine.name === 'duckdb') await client.raw(`DROP SEQUENCE ${sequence}`).catch((): null => null);
         }
      });

      it.runIf(engine.name === 'pg')('identity columns too, and a sequence ahead of the ids stays where it is', async () => {
         const target = `${q(schema)}.${q('it_file_identity')}`;
         await client.raw(`DROP TABLE ${target}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${target} (${q('id')} INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, ${q('ahead')} SERIAL, ${q('code')} VARCHAR(10))`);
         await client.raw(`SELECT setval(pg_get_serial_sequence('${schema}.it_file_identity', 'ahead'), 50)`);
         const file = path.join(dir, 'identity-pg.csv');
         fs.writeFileSync(file, 'id,ahead,code\n1,1,A\n7,2,B\n');
         const column = (column: string) => ({ group: 'file', method: '', params: { column }, value: null as unknown, length: 0 });
         try {
            expect(await ipc.invoke('import-table-file', {
               uid,
               schema,
               table: 'it_file_identity',
               locale: 'en',
               fields: { id: 'INTEGER', ahead: 'INTEGER', code: 'VARCHAR' },
               row: { id: column('id'), ahead: column('ahead'), code: column('code') },
               file: { file },
               taskId: 'identity'
            })).toEqual({ status: 'success', response: 2 });
            const { rows } = await client.raw(`INSERT INTO ${target} (${q('code')}) VALUES ('C') RETURNING ${q('id')} AS id, ${q('ahead')} AS ahead`, { schema });
            expect(rows[0]).toEqual({ id: 8, ahead: 51 });
         }
         finally {
            await client.raw(`DROP TABLE ${target}`).catch((): null => null);
         }
      });

      it.runIf(engine.name === 'firebird')('generators given by a BEFORE INSERT trigger too, one ahead of the ids stays where it is', async () => {
         const drop = async () => {
            await client.raw('DROP TABLE IT_FILE_GEN').catch((): null => null);
            for (const gen of ['IT_FILE_GEN_ID', '"it_file_gen_seq"']) await client.raw(`DROP SEQUENCE ${gen}`).catch((): null => null);
         };
         await drop();
         await client.raw('CREATE TABLE IT_FILE_GEN (ID INTEGER NOT NULL PRIMARY KEY, "seq" INTEGER, CODE VARCHAR(10))');
         await client.raw('CREATE SEQUENCE IT_FILE_GEN_ID');
         await client.raw('CREATE SEQUENCE "it_file_gen_seq"');
         await client.raw('SELECT GEN_ID("it_file_gen_seq", 50) FROM RDB$DATABASE');
         await client.raw(`CREATE TRIGGER IT_FILE_GEN_BI FOR IT_FILE_GEN ACTIVE BEFORE INSERT POSITION 0 AS
            BEGIN
               IF (NEW.ID IS NULL) THEN NEW.ID = GEN_ID(it_file_gen_id, 1);
               IF (NEW."seq" IS NULL) THEN NEW."seq" = NEXT VALUE FOR "it_file_gen_seq";
            END`, { split: false });
         const file = path.join(dir, 'gen-firebird.csv');
         fs.writeFileSync(file, 'ID,seq,CODE\n1,1,A\n7,2,B\n');
         const column = (column: string) => ({ group: 'file', method: '', params: { column }, value: null as unknown, length: 0 });
         try {
            expect(await ipc.invoke('import-table-file', {
               uid,
               schema,
               table: 'IT_FILE_GEN',
               locale: 'en',
               fields: { ID: 'INTEGER', seq: 'INTEGER', CODE: 'VARCHAR' },
               row: { ID: column('ID'), seq: column('seq'), CODE: column('CODE') },
               file: { file },
               taskId: 'gen'
            })).toEqual({ status: 'success', response: 2 });
            await client.raw('INSERT INTO IT_FILE_GEN (CODE) VALUES (\'C\')');
            const { rows } = await client.raw('SELECT ID, "seq" FROM IT_FILE_GEN WHERE CODE = \'C\'');
            expect(Object.values(rows[0]).map(Number)).toEqual([8, 51]);
         }
         finally {
            await drop();
         }
      });

      it.runIf(['mysql', 'maria'].includes(engine.name))('a table without transactions: rows written before an error stay, never twice', async () => {
         const target = `${q(schema)}.${q('it_file_myisam')}`;
         await client.raw(`DROP TABLE ${target}`).catch((): null => null);
         // A duplicate key, not a CHECK: MySQL ignores those before 8.0.16
         await client.raw(`CREATE TABLE ${target} (${q('code')} VARCHAR(10) NOT NULL PRIMARY KEY) ENGINE=MyISAM`);
         const file = path.join(dir, `myisam-${engine.name}.csv`);
         fs.writeFileSync(file, 'code\nA\nB\nA\nD\n');
         try {
            expect(await ipc.invoke('get-table-transactions', { uid, schema, table: 'it_file_myisam' })).toEqual({ status: 'success', response: false });
            expect(await ipc.invoke('get-table-transactions', { uid, schema, table: TABLE })).toEqual({ status: 'success', response: true });

            const result = await ipc.invoke('import-table-file', {
               uid,
               schema,
               table: 'it_file_myisam',
               locale: 'en',
               fields: { code: 'VARCHAR' },
               row: { code: { group: 'file', method: '', params: { column: 'code' }, value: null as unknown, length: 0 } },
               file: { file },
               taskId: 'myisam'
            }) as { status: string; response: string };
            expect(result.status).toBe('error');
            const { rows } = await client.raw(`SELECT ${q('code')} AS code FROM ${target} ORDER BY ${q('code')}`, { schema });
            expect(rows.map((row: { code: string }) => row.code)).toEqual(['A', 'B']);
            expect(result.response).toMatch(/transactions/);
         }
         finally {
            await client.raw(`DROP TABLE ${target}`).catch((): null => null);
         }
      });

      // By default MySQL cuts it with a warning there, unless it is in the first row of the INSERT
      it.runIf(['mysql', 'maria'].includes(engine.name))('a value too long is refused, not cut, in a table without transactions too', async () => {
         const target = `${q(schema)}.${q('it_file_strict')}`;
         const file = path.join(dir, `strict-${engine.name}.csv`);
         fs.writeFileSync(file, 'code\nA\nABCDEFGHIJKLMNOP\n');
         try {
            for (const [storage, kept] of [['MyISAM', ['A']], ['InnoDB', []]] as [string, string[]][]) {
               await client.raw(`DROP TABLE IF EXISTS ${target}`);
               await client.raw(`CREATE TABLE ${target} (${q('code')} VARCHAR(10) NOT NULL) ENGINE=${storage}`);
               const result = await ipc.invoke('import-table-file', {
                  uid,
                  schema,
                  table: 'it_file_strict',
                  locale: 'en',
                  fields: { code: 'VARCHAR' },
                  row: { code: { group: 'file', method: '', params: { column: 'code' }, value: null as unknown, length: 0 } },
                  file: { file },
                  taskId: `strict-${storage}`
               }) as { status: string; response: string };
               expect(result.status, storage).toBe('error');
               expect(result.response).toMatch(/Data too long for column 'code'/);
               const { rows } = await client.raw(`SELECT ${q('code')} AS code FROM ${target}`);
               expect(rows.map((row: { code: string }) => row.code), storage).toEqual(kept);
            }
         }
         finally {
            await client.raw(`DROP TABLE IF EXISTS ${target}`);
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
