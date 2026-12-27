/**
 * A table created with the columns of a file, then filled with its rows; dropped when the rows can't all be written.
 */
import { describe, expect, it, vi } from 'vitest';

import { FileRow, ReadOptions } from '../../../src/main/libs/dataImport/DataFileReader';
import { fileValueSql } from '../../../src/main/libs/dataImport/fileImport';
import { createTableFromImport } from '../../../src/main/libs/dataImport/tableFromFile';
import { offlineClient } from '../../helpers/offlineClient';

const COLUMNS = [{ name: 'Full Name', type: 'VARCHAR' }, { name: 'active', type: 'BOOLEAN' }];

const fakeReader = (rows: FileRow[]) => ({
   count: vi.fn(async () => rows.length),
   read: vi.fn(async (_params: unknown, { onBlock }: ReadOptions) => {
      await onBlock(rows, COLUMNS);
      return { columns: COLUMNS, rows: rows.length };
   })
});

const client = (fail?: (sql: string) => boolean) => {
   const c = offlineClient('mysql');
   c.raw = vi.fn(async (sql: string) => {
      if (fail?.(sql)) throw new Error('Data too long for column \'name\' at row 1');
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
   locale: 'en',
   file: { file: 'people.csv' },
   tableOptions: { engine: 'InnoDB', collation: 'utf8mb4_general_ci', comment: '' },
   columns: [
      { name: 'name', fileColumn: 'Full Name', type: 'VARCHAR', length: 255 },
      { name: 'active', fileColumn: 'active', type: 'TINYINT', length: 1 }
   ]
};

describe('createTableFromImport', () => {
   it('creates the table with the chosen columns, then writes the rows of the file', async () => {
      const c = client();
      const rows = await createTableFromImport(c, params, { reader: fakeReader([['Anna', 'true'], ['Bo', 'false']]), tabUid: 'import-1' });

      expect(rows).toBe(2);
      const create = c.raw.mock.calls[0][0].replace(/\s+/g, ' ');
      expect(create).toContain('CREATE TABLE `shop`.`people`');
      expect(create).toContain('`name` VARCHAR(255) NULL');
      expect(create).toContain('`active` TINYINT(1) NULL');
      expect(create).not.toContain('DEFAULT');
      expect(create).toContain('ENGINE=InnoDB');
      const insert = c.raw.mock.calls[1][0];
      expect(insert).toContain('INSERT INTO `shop`.`people`');
      expect(insert).toContain('(\'Anna\', 1)');
      expect(insert).toContain('(\'Bo\', 0)');
      expect(c.commitTab).toHaveBeenCalledWith('import-1');
   });

   it('drops the table when the rows can\'t all be written', async () => {
      const c = client(sql => sql.startsWith('INSERT'));
      await expect(createTableFromImport(c, params, { reader: fakeReader([['Anna', 'true']]), tabUid: 'import-2' }))
         .rejects.toThrow(/row 1 of the file/i);
      expect(c.raw.mock.calls.at(-1)[0]).toMatch(/DROP TABLE `shop`\.`people`/);
   });

   it('leaves nothing when the table can\'t be created', async () => {
      const c = client(sql => sql.startsWith('CREATE'));
      const reader = fakeReader([['Anna', 'true']]);
      await expect(createTableFromImport(c, params, { reader, tabUid: 'import-3' })).rejects.toThrow();
      expect(reader.read).not.toHaveBeenCalled();
      expect(c.raw.mock.calls.some(([sql]: [string]) => /DROP/.test(sql))).toBe(false);
   });
});

describe('fileValueSql', () => {
   it('writes true and false as 1 and 0 in numeric columns (booleans of MySQL)', () => {
      const { dialect } = offlineClient('mysql');
      expect(fileValueSql(dialect, 'TINYINT', 'TRUE')).toBe('1');
      expect(fileValueSql(dialect, 'INT', 'false')).toBe('0');
      expect(fileValueSql(dialect, 'INT', 'yes')).toBe('\'yes\'');
   });
});
