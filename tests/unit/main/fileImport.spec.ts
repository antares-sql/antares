/**
 * Rows of a file written into a table: in blocks, in one transaction on a connection of its own, undone at the
 * first error or when cancelled. File columns are mixed with fixed and generated values.
 */
import { describe, expect, it, vi } from 'vitest';

import { FileRow, ReadOptions } from '../../../src/main/libs/dataImport/DataFileReader';
import { fileValueSql, importFile } from '../../../src/main/libs/dataImport/fileImport';
import { offlineClient } from '../../helpers/offlineClient';

const COLUMNS = [{ name: 'Full Name', type: 'VARCHAR' }, { name: 'age', type: 'BIGINT' }];

/** A reader serving these blocks */
const fakeReader = (blocks: FileRow[][]) => ({
   count: vi.fn(async () => blocks.flat().length),
   read: vi.fn(async (_params: unknown, { onBlock, signal }: ReadOptions) => {
      let rows = 0;
      for (const block of blocks) {
         if (signal?.aborted) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
         await onBlock(block, COLUMNS);
         rows += block.length;
      }
      return { columns: COLUMNS, rows };
   })
});

const client = (fail?: (sql: string) => boolean) => {
   const c = offlineClient('mysql');
   c.raw = vi.fn(async (sql: string) => {
      if (fail?.(sql)) throw new Error('Incorrect integer value: \'x\' for column \'age\' at row 1');
      return { rows: [], report: { affectedRows: 0 } };
   });
   c.useStrictWrites = vi.fn(async () => undefined);
   c.commitTab = vi.fn(async () => undefined);
   c.rollbackTab = vi.fn(async () => undefined);
   c.destroyConnectionToCommit = vi.fn(async () => undefined);
   return c;
};

const params = {
   uid: 'c1',
   schema: 'shop',
   table: 'people',
   fields: { name: 'VARCHAR', age: 'INT', note: 'VARCHAR' },
   locale: 'en',
   row: {
      name: { group: 'file', method: '', params: { column: 'Full Name' }, value: null as unknown, length: 0 },
      age: { group: 'file', method: '', params: { column: 'age' }, value: null as unknown, length: 0 },
      note: { group: 'manual', method: '', params: {}, value: 'from csv', length: 0 }
   },
   file: { file: 'people.csv' }
};

describe('importFile', () => {
   it('writes every block in one transaction of its own connection, then commits', async () => {
      const c = client();
      const progress = vi.fn();
      const rows = await importFile(c, params, {
         reader: fakeReader([[['Anna', '30'], ['Bo', null]], [['Cy', '5']]]),
         tabUid: 'import-1',
         onProgress: progress
      });

      expect(rows).toBe(3);
      expect(c.raw).toHaveBeenCalledTimes(2);
      const [sql, args] = c.raw.mock.calls[0];
      expect(sql).toContain('INSERT INTO `shop`.`people`');
      expect(sql).toContain('(\'Anna\', 30, \'from csv\')');
      expect(sql).toContain('(\'Bo\', NULL, \'from csv\')');
      expect(args).toMatchObject({ tabUid: 'import-1', autocommit: false });
      // Before the rows: no value is written cut or changed
      expect(c.useStrictWrites).toHaveBeenCalledWith('import-1');
      expect(c.useStrictWrites.mock.invocationCallOrder[0]).toBeLessThan(c.raw.mock.invocationCallOrder[0]);
      expect(c.commitTab).toHaveBeenCalledWith('import-1');
      expect(c.rollbackTab).not.toHaveBeenCalled();
      expect(c.destroyConnectionToCommit).toHaveBeenCalledWith('import-1');
      expect(progress).toHaveBeenLastCalledWith({ rows: 3, percentage: 100 });
   });

   it('undoes everything at the first error, saying the row of the file', async () => {
      const c = client(sql => sql.includes('\'x\''));
      const importing = importFile(c, params, {
         reader: fakeReader([[['Anna', '30']], [['Bo', '1'], ['Cy', 'x']]]),
         tabUid: 'import-2'
      });
      await expect(importing).rejects.toThrow(/row 3 of the file.*Incorrect integer value/i);
      expect(c.commitTab).not.toHaveBeenCalled();
      expect(c.rollbackTab).toHaveBeenCalledWith('import-2');
      expect(c.destroyConnectionToCommit).toHaveBeenCalledWith('import-2');
   });

   it('cancelled: nothing stays', async () => {
      const c = client();
      const controller = new AbortController();
      const importing = importFile(c, params, {
         reader: fakeReader([[['Anna', '30']], [['Bo', '1']]]),
         tabUid: 'import-3',
         signal: controller.signal,
         onProgress: () => controller.abort()
      });
      await expect(importing).rejects.toThrow(/abort/i);
      expect(c.commitTab).not.toHaveBeenCalled();
      expect(c.rollbackTab).toHaveBeenCalledWith('import-3');
   });

   it('refuses a file column that is not in the file', async () => {
      const c = client();
      const wrong = { ...params, row: { ...params.row, age: { ...params.row.age, params: { column: 'years' } } } };
      await expect(importFile(c, wrong, { reader: fakeReader([[['Anna', '30']]]), tabUid: 'import-4' }))
         .rejects.toThrow(/"years"/);
      expect(c.raw).not.toHaveBeenCalled();
   });
});

describe('importFile: empty cells of a CSV', () => {
   const run = async (file: typeof params.file & { options?: unknown }) => {
      const c = client();
      await importFile(c, { ...params, file } as typeof params, { reader: fakeReader([[[null, null]]]), tabUid: 'import-e' });
      return c.raw.mock.calls[0][0] as string;
   };

   it('NULL by default', async () => {
      expect(await run({ file: 'people.csv' })).toContain('(NULL, NULL, \'from csv\')');
   });

   it('as empty text, when asked, into the text columns only', async () => {
      const sql = await run({ file: 'people.csv', options: { encoding: 'utf-8', decimal: '.', emptyCells: 'text' } });
      expect(sql).toContain('(\'\', NULL, \'from csv\')');
   });
});

describe('fileValueSql: values of a file someone else may have written', () => {
   const { dialect } = offlineClient('mysql');

   it('writes unquoted only plain numbers and booleans', () => {
      expect(fileValueSql(dialect, 'INT', ' 42 ')).toBe('42');
      expect(fileValueSql(dialect, 'DOUBLE', '-1.5e3')).toBe('-1.5e3');
      expect(fileValueSql(dialect, 'INT', '1); DROP TABLE people; --')).toBe('\'1); DROP TABLE people; --\'');
      expect(fileValueSql(dialect, 'BOOLEAN', 'no')).toBe('false');
      expect(fileValueSql(dialect, 'BOOLEAN', 'true; DROP TABLE x')).toBe('\'true; DROP TABLE x\'');
      expect(fileValueSql(dialect, 'INT', null)).toBe('NULL');
   });

   it('bytes of the file (hexadecimal): bytes into a binary column, their hexadecimal text elsewhere', () => {
      expect(fileValueSql(dialect, 'BLOB', '00FF41', true)).toBe(dialect.literals.blob(Buffer.from([0, 255, 65])));
      expect(fileValueSql(dialect, 'VARCHAR', '00FF41', true)).toBe('\'00FF41\'');
      // Fixed-length bytes too (a UUID of a Parquet file into BINARY(16))
      expect(fileValueSql(dialect, 'BINARY', '00FF41', true)).toBe(dialect.literals.blob(Buffer.from([0, 255, 65])));
      expect(fileValueSql(dialect, 'BLOB', null, true)).toBe('NULL');
      // Not hexadecimal: never read as a path
      expect(fileValueSql(dialect, 'BLOB', 'C:\\x', true)).toBe(dialect.literals.blob(Buffer.alloc(0)));
   });

   it('reads the bytes written in a text file, and leaves any other text as it is', () => {
      const bytes = dialect.literals.blob(Buffer.from([0, 255, 65]));
      expect(fileValueSql(dialect, 'BLOB', '0x00FF41')).toBe(bytes);
      expect(fileValueSql(dialect, 'BINARY', '0x00ff41')).toBe(bytes);
      expect(fileValueSql(dialect, 'BLOB', '0x')).toBe(dialect.literals.blob(Buffer.alloc(0)));
      expect(fileValueSql(dialect, 'BIT', '0x0A01')).toBe(dialect.literals.bits('0000101000000001'));
      // A JSON of the old versions
      expect(fileValueSql(dialect, 'BLOB', '{ "type": "Buffer", "data": [0, 255, 65] }')).toBe(bytes);
      expect(fileValueSql(dialect, 'VARCHAR', '0x00FF41')).toBe('\'0x00FF41\'');
      for (const text of ['AP9B', '0x0', '0xZZ', '00FF41', '{"type": "Buffer", "data": 1}', '{"type": "Buffer"'])
         expect(fileValueSql(dialect, 'BLOB', text)).toBe(dialect.quoteString(text));
   });

   it('never reads a file for a binary column', () => {
      expect(fileValueSql(dialect, 'BLOB', 'C:\\Windows\\win.ini')).toBe('\'C:\\\\Windows\\\\win.ini\'');
   });

   it('quotes dates and texts', () => {
      expect(fileValueSql(dialect, 'DATE', '2024-12-31')).toBe('\'2024-12-31\'');
      expect(fileValueSql(dialect, 'VARCHAR', 'l\'anno')).toBe('\'l\\\'anno\'');
   });
});

describe('importFile on an engine without multi-row INSERT', () => {
   it('groups the statements of a block in one round trip (EXECUTE BLOCK of Firebird)', async () => {
      const c = offlineClient('firebird');
      c.raw = vi.fn(async () => ({ rows: [], report: { affectedRows: 0 } }));
      c.commitTab = vi.fn(async () => undefined);
      c.rollbackTab = vi.fn(async () => undefined);
      c.destroyConnectionToCommit = vi.fn(async () => undefined);

      await importFile(c, { ...params, schema: '' }, { reader: fakeReader([[['Anna', '30'], ['Bo', '1']]]), tabUid: 'import-fb' });
      // On the connection of the import (the identities are moved after the commit, on another one)
      const inserts = c.raw.mock.calls.filter(([, args]: [string, { tabUid?: string }]) => args?.tabUid === 'import-fb');
      expect(inserts).toHaveLength(1);
      const [sql, args] = inserts[0];
      expect(sql).toMatch(/^EXECUTE BLOCK AS BEGIN\nINSERT INTO .*'Anna'.*;\nINSERT INTO .*'Bo'.*;\nEND$/);
      expect(args).toMatchObject({ split: false });
   });
});

describe('FirebirdDialect.statementBlocks', () => {
   it('keeps each block under the length of a statement, a longer statement alone', () => {
      const { dialect } = offlineClient('firebird');
      const blocks = dialect.statementBlocks(['A'.repeat(40), 'B'.repeat(40), 'C'.repeat(200), 'D'], 100);
      expect(blocks).toEqual([
         `EXECUTE BLOCK AS BEGIN\n${'A'.repeat(40)};\n${'B'.repeat(40)};\nEND`,
         'C'.repeat(200),
         'EXECUTE BLOCK AS BEGIN\nD;\nEND'
      ]);
   });

   it('keeps each block under 255 statements, the contexts Firebird allows', () => {
      const { dialect } = offlineClient('firebird');
      const blocks = dialect.statementBlocks(Array.from({ length: 600 }, () => 'X'));
      expect(blocks.map((block: string) => block.split('\n').length - 2)).toEqual([250, 250, 100]);
   });
});
