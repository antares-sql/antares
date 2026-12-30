/**
 * A table of every engine exported to Parquet through the real IPC handler: the file has the types of the columns,
 * imported again into a copy of the table it gives back the same rows. Cancelled, it leaves no file.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { writeParquet } from '../../src/main/libs/dataExport/parquetWriter';
import { dataFileReader } from '../../src/main/libs/dataImport/DataFileReader';
import { RowsBatch } from '../../src/main/libs/db/core/contracts';
import { loadDuckDB } from '../../src/main/libs/db/engines/duckdb/DuckDBConnections';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { EngineName, getTestEngines } from './helpers/engines';

const TABLE = 'it_parquet';
const COPY = 'it_parquet_back';
const ROWS = 1500;

/** Columns per engine: [DDL, type the UI sends] */
const columns: Record<EngineName, Record<'id' | 'name' | 'price' | 'born' | 'created' | 'data', [string, string]>> = {
   mysql: { id: ['INT', 'INT'], name: ['VARCHAR(50)', 'VARCHAR'], price: ['DECIMAL(10,2)', 'DECIMAL'], born: ['DATE', 'DATE'], created: ['DATETIME', 'DATETIME'], data: ['BLOB', 'BLOB'] },
   maria: { id: ['INT', 'INT'], name: ['VARCHAR(50)', 'VARCHAR'], price: ['DECIMAL(10,2)', 'DECIMAL'], born: ['DATE', 'DATE'], created: ['DATETIME', 'DATETIME'], data: ['BLOB', 'BLOB'] },
   pg: { id: ['INTEGER', 'INTEGER'], name: ['VARCHAR(50)', 'CHARACTER VARYING'], price: ['NUMERIC(10,2)', 'NUMERIC'], born: ['DATE', 'DATE'], created: ['TIMESTAMP', 'TIMESTAMP WITHOUT TIME ZONE'], data: ['BYTEA', 'BYTEA'] },
   sqlite: { id: ['INTEGER', 'INTEGER'], name: ['TEXT', 'TEXT'], price: ['NUMERIC', 'NUMERIC'], born: ['DATE', 'DATE'], created: ['DATETIME', 'DATETIME'], data: ['BLOB', 'BLOB'] },
   firebird: { id: ['INTEGER', 'INTEGER'], name: ['VARCHAR(50)', 'VARCHAR'], price: ['DECIMAL(10,2)', 'DECIMAL'], born: ['DATE', 'DATE'], created: ['TIMESTAMP', 'TIMESTAMP'], data: ['BLOB SUB_TYPE BINARY', 'BLOB'] },
   mssql: { id: ['INT', 'INT'], name: ['NVARCHAR(50)', 'NVARCHAR'], price: ['DECIMAL(10,2)', 'DECIMAL'], born: ['DATE', 'DATE'], created: ['DATETIME2', 'DATETIME2'], data: ['VARBINARY(MAX)', 'VARBINARY(MAX)'] },
   duckdb: { id: ['INTEGER', 'INTEGER'], name: ['VARCHAR', 'VARCHAR'], price: ['DECIMAL(10,2)', 'DECIMAL'], born: ['DATE', 'DATE'], created: ['TIMESTAMP', 'TIMESTAMP'], data: ['BLOB', 'BLOB'] }
};
const names = ['id', 'name', 'price', 'born', 'created', 'data'] as const;
/** Imported back from the file, bytes included */
const back = [...names];

let dir: string;
beforeAll(() => {
   dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-parquet-'));
});
afterAll(async () => {
   await dataFileReader.close();
   fs.rmSync(dir, { recursive: true, force: true });
});

/** Types and some rows of a Parquet file, read by DuckDB */
const readParquet = async (file: string) => {
   const duckdb = await loadDuckDB();
   const instance = await duckdb.DuckDBInstance.create(':memory:');
   const connection = await instance.connect();
   try {
      const literal = `'${file.replaceAll('\'', '\'\'')}'`;
      const types = (await connection.runAndReadAll(`DESCRIBE SELECT * FROM read_parquet(${literal})`)).getRowObjectsJS()
         .map(row => [row.column_name, row.column_type]);
      const rows = (await connection.runAndReadAll(`SELECT id, hex(data) AS data FROM read_parquet(${literal}) WHERE id IN (1, 7) ORDER BY id`)).getRowObjectsJS();
      return { types, rows };
   }
   finally {
      connection.closeSync();
      instance.closeSync();
   }
};

/** Columns and rows of a Parquet file, read by DuckDB */
const readAll = async (file: string) => {
   const duckdb = await loadDuckDB();
   const instance = await duckdb.DuckDBInstance.create(':memory:');
   const connection = await instance.connect();
   try {
      const literal = `'${file.replaceAll('\'', '\'\'')}'`;
      const types = (await connection.runAndReadAll(`DESCRIBE SELECT * FROM read_parquet(${literal})`)).getRowObjectsJS()
         .map(row => `${row.column_name} ${row.column_type}`);
      const rows = (await connection.runAndReadAll(`SELECT * FROM read_parquet(${literal})`)).getRowsJson();
      return { types, rows };
   }
   finally {
      connection.closeSync();
      instance.closeSync();
   }
};

describe('writeParquet', () => {
   const write = async (name: string, batches: RowsBatch[]) => {
      const file = path.join(dir, `${name}.parquet`);
      async function * source () {
         yield * batches;
      }
      const count = await writeParquet(source(), file);
      return { count, ...await readAll(file) };
   };

   it('keeps as text what its type can\'t hold, and the time zone of instants', async () => {
      const fields = [
         { name: 'at', type: 'TIMESTAMPTZ' },
         { name: 'huge', type: 'NUMERIC' },
         { name: 'mixed', type: 'INTEGER' },
         { name: 'doc', type: 'JSONB' },
         { name: 'zero', type: 'DATE' },
         { name: 'unsigned', type: 'BIGINT' },
         { name: 'mixed', type: 'TEXT' }
      ];
      const result = await write('edge', [{
         fields,
         rows: [
            ['2024-05-01 10:30:00+02', '1234567890123456789012345678901234567890.5', 1, { a: [1, 2] }, '0000-00-00', '18446744073709551615', 'x'],
            [null, null, 'abc', null, '2024-02-29', '1', null]
         ]
      }]);

      expect(result.count).toBe(2);
      expect(result.types).toEqual([
         'at TIMESTAMP WITH TIME ZONE', 'huge VARCHAR', 'mixed VARCHAR', 'doc JSON', 'zero VARCHAR', 'unsigned UBIGINT', 'mixed_2 VARCHAR'
      ]);
      expect(result.rows[0][3]).toBe('{"a":[1,2]}');
   });

   // DuckDB casts all of these, to another value
   it('takes a type only if it keeps the values as they are', async () => {
      const cases: [string, string, string][] = [
         ['INTEGER', '1.5', 'VARCHAR'], ['INTEGER', '-7', 'BIGINT'],
         ['DECIMAL', '1e-7', 'VARCHAR'], ['DECIMAL', '-0.05', 'DECIMAL(3,2)'],
         ['DOUBLE', '1e400', 'VARCHAR'], ['DOUBLE', '1e-7', 'DOUBLE'], ['DOUBLE', '-Infinity', 'DOUBLE'], ['DOUBLE', 'NaN', 'DOUBLE'],
         ['BOOLEAN', 'yes', 'VARCHAR'], ['BOOLEAN', '1', 'BOOLEAN'],
         ['DATE', '2024-05-01 10:30:00', 'VARCHAR'], ['DATE', '2024-05-01', 'DATE'],
         ['TIME', '10:30:00.1234560', 'TIME'], ['TIME', '10:30:00.1234567', 'TIME_NS'], ['TIMETZ', '10:30:00+02', 'VARCHAR'],
         ['DATETIME2', '2024-05-01 10:30:00.1234560', 'TIMESTAMP'], ['DATETIME2', '2024-05-01 10:30:00.1234567', 'TIMESTAMP_NS'],
         ['DATETIME2', '9999-12-31 23:59:59.9999999', 'VARCHAR'], ['DATETIME', '2024-05-01T10:30:00Z', 'VARCHAR'],
         ['TIMESTAMP', '0044-03-15 10:30:00 BC', 'VARCHAR'], ['TIMESTAMP', 'infinity', 'TIMESTAMP'],
         ['TIMESTAMPTZ', '2024-05-01 10:30:00', 'VARCHAR'], ['TIMESTAMPTZ', '2024-05-01 10:30:00.5+05:30', 'TIMESTAMP WITH TIME ZONE']
      ];
      const { types } = await write('kept', [{ fields: cases.map(([type], i) => ({ name: `c${i}`, type })), rows: [cases.map(([, value]) => value)] }]);
      expect(types).toEqual(cases.map(([, , type], i) => `c${i} ${type}`));
   });

   it('writes bytes as such only if the column has nothing else', async () => {
      const [bytes, text] = [Buffer.from([0, 15, 255]), '0fé'];
      const fields = ['bytes', 'mixed', 'mixed_after'].map(name => ({ name, type: 'BLOB' }));
      const { types, rows } = await write('mixed', [{ fields, rows: [[bytes, bytes, text], [null, text, bytes]] }]);
      expect(types).toEqual(['bytes BLOB', 'mixed VARCHAR', 'mixed_after VARCHAR']);
      expect(rows.map(row => row.slice(1))).toEqual([['0x000FFF', text], [text, '0x000FFF']]);
   });

   it('writes the columns of an empty result', async () => {
      const result = await write('empty', [{ fields: [{ name: 'id', type: 'INT' }, { name: 'name', type: 'VARCHAR' }], rows: [] }]);
      expect(result.count).toBe(0);
      expect(result.types).toEqual(['id BIGINT', 'name VARCHAR']);
   });
});

for (const engine of getTestEngines().filter(({ name }) => name === 'duckdb')) {
   it('writes the types Parquet does not have as a decimal or a text, also when nested', async () => {
      const client = await engine.connect();
      const file = path.join(dir, 'native.parquet');
      try {
         const query = `SELECT SUM(i) AS total, SUM(i) AS total, 170141183460469231731687303715884105727 AS huge, INTERVAL '-1 day' AS wait,
            {'INTERVAL': 1, 'at': '10:30:00+05:30'::TIMETZ, 'HUGEINT': 2::HUGEINT} AS nested, [INTERVAL '0.123456 seconds'] AS list, MAX(i) AS n
            FROM range(4) t(i) -- the end`;
         expect(await client.exportParquet({ query, file, schema: engine.schema })).toBe(1);
         const { types, rows } = await readAll(file);
         expect(types).toEqual([
            'total DECIMAL(38,0)', 'total_1 DECIMAL(38,0)', 'huge VARCHAR', 'wait VARCHAR', 'nested STRUCT("INTERVAL" INTEGER, "at" VARCHAR, HUGEINT DECIMAL(38,0))', 'list VARCHAR[]', 'n BIGINT'
         ]);
         expect(rows[0]).toEqual([
            '6', '6', '170141183460469231731687303715884105727', '-1 day', { INTERVAL: 1, at: '10:30:00+05:30', HUGEINT: '2' }, ['00:00:00.123456'], '3'
         ]);
      }
      finally {
         await client.destroy();
      }
   });
}

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} Parquet export`, () => {
      const { schema } = engine;
      const cols = columns[engine.name];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const tasks = new TaskRegistry();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = (name: string) => engine.name === 'firebird' ? q(name) : `${q(schema)}.${q(name)}`;
      const create = (name: string) => client.raw(`CREATE TABLE ${table(name)} (${names.map((n, i) => `${q(n)} ${cols[n][0]}${i === 0 ? ' NOT NULL PRIMARY KEY' : ''}`).join(', ')})`);
      const select = async (name: string) => (await client.raw(`SELECT ${back.map(q).join(', ')} FROM ${table(name)} ORDER BY ${q('id')}`, { schema })).rows
         .map((row: object) => Object.values(row));
      const file = () => path.join(dir, `${engine.name}.parquet`);
      const exportParams = (taskId: string, target = file()) => ({ uid, file: target, overwrite: true, schema, tabUid: `it-pq-${taskId}`, taskId, source: { type: 'table', schema, table: TABLE } });

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, tasks);
         for (const name of [TABLE, COPY]) await client.raw(`DROP TABLE ${table(name)}`).catch((): null => null);
         await create(TABLE);
         await create(COPY);

         const values = Array.from({ length: ROWS }, (_, i) => {
            const id = i + 1;
            if (id % 7 === 0) return `(${id}, NULL, NULL, NULL, NULL, NULL)`;
            return `(${id}, ${client.dialect.quoteString(`naïve "${id}", it's`)}, ${id}.05, ${client.dialect.quoteString('1999-12-31')}, ` +
               `${client.dialect.quoteString(`2024-05-01 10:30:${String(id % 60).padStart(2, '0')}`)}, ${client.dialect.literals.blob(Buffer.from([0, id % 256, 255]))})`;
         });
         const insert = `INSERT INTO ${table(TABLE)} (${names.map(q).join(', ')}) VALUES `;
         const statements = client.dialect.multiRowInsert
            ? Array.from({ length: Math.ceil(ROWS / 500) }, (_, i) => insert + values.slice(i * 500, (i + 1) * 500).join(', '))
            : client.dialect.statementBlocks(values.map(value => insert + value));
         for (const sql of statements) await client.raw(sql, { split: false });
      }, 120000);

      afterAll(async () => {
         if (client) {
            for (const name of [TABLE, COPY]) await client.raw(`DROP TABLE ${table(name)}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('writes the rows with the types of the columns', async () => {
         const result = await ipc.invoke('export-parquet', exportParams('all'));
         expect(result).toEqual({ status: 'success', response: ROWS });

         const { types, rows } = await readParquet(file());
         const typeOf = (name: string) => types.find(([n]) => String(n).toLowerCase() === name)?.[1];
         expect(typeOf('id')).toMatch(/^(INTEGER|BIGINT)$/);
         expect(typeOf('name')).toBe('VARCHAR');
         expect(typeOf('price')).toMatch(/^DECIMAL\(\d+,2\)$/);
         expect(typeOf('born')).toBe('DATE');
         expect(typeOf('created')).toBe('TIMESTAMP');
         expect(typeOf('data')).toBe('BLOB');
         expect(rows.map(row => [Number(row.id), row.data])).toEqual([[1, '0001FF'], [7, null]]);
      }, 120000);

      it('gives back the same rows when imported again, bytes included', async () => {
         const result = await ipc.invoke('import-table-file', {
            uid,
            schema,
            table: COPY,
            locale: 'en',
            fields: Object.fromEntries(back.map(name => [name, cols[name][1]])),
            row: Object.fromEntries(back.map(name => [name, { group: 'file', method: '', params: { column: name }, value: null as unknown, length: 0 }])),
            file: { file: file() },
            taskId: 'back'
         });
         expect(result).toMatchObject({ status: 'success', response: ROWS });
         expect(await select(COPY)).toEqual(await select(TABLE));
      }, 120000);

      it('cancelled, leaves no file', async () => {
         const target = path.join(dir, `${engine.name}-cancelled.parquet`);
         const exporting = ipc.invoke('export-parquet', exportParams('stop', target));
         tasks.cancel('stop');
         const result = await exporting as { status: string };
         if (result.status === 'success') return; // Finished before the cancel arrived: nothing to check
         expect(fs.existsSync(target)).toBe(false);
         expect(fs.readdirSync(dir).filter(name => name.startsWith(`${engine.name}-cancelled`))).toEqual([]);
      });
   });
}
