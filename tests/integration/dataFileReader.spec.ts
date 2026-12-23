/**
 * Files to import into any engine: DuckDB in memory reads them, apart from the connection, in blocks.
 * The detection of encoding and number format is the one of the DuckDB connections.
 */
import { MEMORY_DATABASE } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { DataFileReader, dataFileReader } from '../../src/main/libs/dataImport/DataFileReader';
import { createClient } from '../../src/main/libs/db/EngineRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const hasDuckDB = getTestEngines().some(engine => engine.name === 'duckdb');

describe.runIf(hasDuckDB)('data file reader', () => {
   let dir: string;
   const reader = new DataFileReader();
   const write = (name: string, content: string | Buffer) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, content);
      return file;
   };

   beforeAll(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-reader-'));
   });
   afterAll(async () => {
      await reader.close();
      fs.rmSync(dir, { recursive: true, force: true });
   });

   it('previews a CSV as a DuckDB connection does', async () => {
      const file = write('excel.csv', Buffer.from('nome;prezzo;data\nCaffè;1.234,50;31/12/2024\nTè;2,30;01/02/2025\n', 'latin1'));
      const preview = await reader.preview({ file });
      expect(preview).toEqual({
         options: { encoding: 'latin-1', decimal: ',' },
         columns: [{ name: 'nome', type: 'VARCHAR' }, { name: 'prezzo', type: 'DOUBLE' }, { name: 'data', type: 'DATE' }],
         rows: [['Caffè', '1234.5', '2024-12-31'], ['Tè', '2.3', '2025-02-01']]
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const duck: any = createClient({ client: 'duckdb', params: { databasePath: MEMORY_DATABASE, readonly: false } as never });
      await duck.connect();
      try {
         expect(await duck.previewDataFile({ file })).toEqual(preview);
      }
      finally {
         await duck.destroy();
      }
   });

   it('measures the longest value of each column, to size a new table', async () => {
      const file = write('lengths.csv', 'id,name,empty\n1,Anna,\n22,Bartolomeo,\n');
      expect(await reader.textLengths({ file })).toEqual({ id: 2, name: 10, empty: 0 });
   });

   it('reads nested values as JSON when asked', async () => {
      const file = write('nested.json', JSON.stringify([{ id: 1, tags: ['a', 'b'], info: { x: 1 } }]));
      const read = async (nestedAsJson: boolean) => {
         const rows: unknown[] = [];
         await reader.read({ file, nestedAsJson }, { onBlock: async block => {
            rows.push(...block);
         } });
         return rows;
      };
      expect(await read(true)).toEqual([['1', '["a","b"]', '{"x":1}']]);
      expect(await read(false)).toEqual([['1', '[a, b]', '{\'x\': 1}']]);
      expect(await reader.textLengths({ file, nestedAsJson: true })).toMatchObject({ tags: 9, info: 7 });
   });

   it('reads all the rows in blocks, values as text, and counts them', async () => {
      const lines = Array.from({ length: 2500 }, (_, i) => `${i},${i % 3 ? `n${i}` : ''}`);
      const file = write('rows.csv', ['id,name', ...lines].join('\n'));
      expect(await reader.count({ file })).toBe(2500);

      const blocks: (string | null)[][][] = [];
      const { columns, rows } = await reader.read({ file }, { blockSize: 1000,
         onBlock: async block => {
            blocks.push(block);
         } });
      expect(columns.map(column => column.name)).toEqual(['id', 'name']);
      expect(rows).toBe(2500);
      expect(blocks.map(block => block.length)).toEqual([1000, 1000, 500]);
      expect(blocks[0][0]).toEqual(['0', null]);
      expect(blocks[2][498]).toEqual(['2498', 'n2498']);
      expect(blocks[2][499]).toEqual(['2499', null]);
   });

   /** Every value of a column read for an import */
   const readColumn = async (file: string, column: number) => {
      const values: (string | null)[] = [];
      await reader.read({ file }, { onBlock: async block => {
         values.push(...block.map(row => row[column]));
      } });
      return values;
   };

   it('reads as written a column whose values change type after the rows DuckDB samples', async () => {
      // Large enough for the samples of DuckDB, taken along the file, to miss the one text
      const lines = Array.from({ length: 400000 }, (_, i) => `${i === 250000 ? 'A12' : i},some text to make the file long`);
      const file = write('late-text.csv', ['code,name', ...lines].join('\n'));
      const codes = await readColumn(file, 0);
      expect(codes.length).toBe(400000);
      expect(codes[250000]).toBe('A12');
      expect(codes[249999]).toBe('249999');
   });

   it('keeps every digit of the numbers, also with the decimal comma', async () => {
      const dot = write('digits.csv', 'id,n\n1,0.12345678901234567890123\n2,1.50\n');
      expect(await readColumn(dot, 1)).toEqual(['0.12345678901234567890123', '1.50']);
      const comma = write('digits-comma.csv', 'id;n\n1;12.345.678.901.234,56\n2;2,30\n3;7\n');
      expect(await readColumn(comma, 1)).toEqual(['12345678901234.56', '2.30', '7']);
   });

   it('gives the dates of the file format as ISO, keeping as written the ones that don\'t follow it', async () => {
      const lines = Array.from({ length: 400000 }, (_, i) => `${i},${i === 250000 ? 'sometime' : '31/12/2024'},some text to make the file long`);
      const file = write('dates.csv', ['id,day,note', ...lines].join('\n'));
      const days = await readColumn(file, 1);
      expect(days[0]).toBe('2024-12-31');
      expect(days[250000]).toBe('sometime');
   });

   it('stops when aborted', async () => {
      const file = write('abort.csv', ['a', ...Array.from({ length: 3000 }, (_, i) => String(i))].join('\n'));
      const controller = new AbortController();
      let calls = 0;
      const reading = reader.read({ file }, { blockSize: 1000,
         signal: controller.signal,
         onBlock: async () => {
            calls++;
            controller.abort();
         } });
      await expect(reading).rejects.toThrow(/abort/i);
      expect(calls).toBe(1);
   });

   it('a missing file: an error', async () => {
      await expect(reader.preview({ file: path.join(dir, 'missing.csv') })).rejects.toThrow();
   });
});

describe.runIf(hasDuckDB)('preview of a file to import', () => {
   it('is the same for every connection: the file is read apart from it', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-it-preview-'));
      const file = path.join(dir, 'a.csv');
      fs.writeFileSync(file, 'a;b\n1;2,5\n');
      const ipc = fakeIpc();
      tables({}, ipc.ipc);
      const { status, response } = await ipc.invoke('preview-import-file', { file }) as { status: string; response: unknown };
      expect(status).toBe('success');
      expect(response).toEqual({ options: { encoding: 'utf-8', decimal: ',' }, columns: [{ name: 'a', type: 'BIGINT' }, { name: 'b', type: 'DOUBLE' }], rows: [['1', '2.5']] });
      await dataFileReader.close();
      fs.rmSync(dir, { recursive: true, force: true });
   });
});
