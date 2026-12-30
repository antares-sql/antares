import { InsertRowsParams } from 'common/interfaces/tableApis';
import { describe, expect, it } from 'vitest';

import { displayRow, generateRowValues, toSqlRow } from '../../../src/main/libs/fakeRows';
import { offlineClient } from '../../helpers/offlineClient';

const manual = (value: unknown) => ({ group: 'manual', method: null as string, params: {}, value, length: null as number });

describe('generateRowValues', () => {
   it('repeats manual values and runs generators with their params', async () => {
      const rows = await generateRowValues({
         row: { a: manual('x'), b: { group: 'random', method: 'number', params: { min: '5', max: '5' }, value: null, length: null } },
         fields: { a: 'VARCHAR', b: 'INT' },
         locale: 'en'
      }, 3);

      expect(rows).toEqual([{ a: 'x', b: 5 }, { a: 'x', b: 5 }, { a: 'x', b: 5 }]);
   });

   it('cuts generated strings to the column length', async () => {
      const rows = await generateRowValues({
         row: { s: { group: 'lorem', method: 'sentence', params: {}, value: null, length: 3 } },
         fields: { s: 'VARCHAR' },
         locale: 'en'
      }, 10);

      for (const row of rows)
         expect((row.s as string).length).toBeLessThanOrEqual(3);
   });

   it('uses the language of the fake data', async () => {
      const rows = await generateRowValues({
         row: { n: { group: 'name', method: 'firstName', params: {}, value: null, length: null } },
         fields: { n: 'VARCHAR' },
         locale: 'ja'
      }, 5);

      expect(rows.some(row => /[^ -~]/.test(row.n as string))).toBe(true);
   });
});

describe('binary columns', () => {
   const { dialect } = offlineClient('mysql');
   const uuid = '00112233-4455-6677-8899-aabbccddeeff';
   const readFile = (): Buffer => {
      throw new Error('read as a path');
   };
   const sql = (value: unknown, column: Partial<InsertRowsParams['row'][string]>, type = 'VARBINARY') =>
      toSqlRow(dialect, { row: { id: { group: 'manual', isText: true, ...column } as InsertRowsParams['row'][string] }, fields: { id: type } }, { id: value }, readFile).id;
   const blob = (hex: string) => dialect.literals.blob(Buffer.from(hex, 'hex'));

   it('takes a typed value for bytes or a text, never for the path of a file', () => {
      expect(sql('0x00FF', {})).toBe(blob('00FF'));
      expect(sql('C:\\x', {})).toBe(blob('433A5C78'));
      expect(sql('0x00FF', { isText: undefined }, 'BINARY')).toBe(blob('00FF'));
      expect(() => sql('C:\\x', { isText: false })).toThrow('read as a path');
   });

   it('writes the 16 bytes of a UUID, typed or generated, where its text does not fit', () => {
      for (const group of ['manual', 'random']) {
         expect(sql(uuid, { group, size: 16 })).toBe(blob('00112233445566778899aabbccddeeff'));
         expect(sql(uuid, { group, size: 36 })).toBe(blob(Buffer.from(uuid).toString('hex')));
         expect(sql(uuid, { group })).toBe(blob(Buffer.from(uuid).toString('hex')));
      }
   });

   it('writes the existing values of a foreign key', () => {
      expect(sql(Buffer.from([0, 255]), { group: 'foreign', isText: undefined })).toBe(blob('00FF'));
      expect(displayRow({ id: new Uint8Array([0, 255]) })).toEqual({ id: '0x00FF' });
   });
});

describe('displayRow', () => {
   it('shows values as text: NULL as null, dates formatted', () => {
      expect(displayRow({ a: null, b: 5, c: new Date(2024, 0, 2, 3, 4, 5), d: 'x' }))
         .toEqual({ a: null, b: '5', c: '2024-01-02 03:04:05', d: 'x' });
   });
});

describe('toSqlRow', () => {
   it('renders manual values with formatValue and generated ones as literals', () => {
      const { dialect } = offlineClient('mysql');
      const row = {
         m: manual(null),
         s: { group: 'name', method: 'firstName', params: {}, value: null as unknown, length: null as number },
         d: { group: 'date', method: 'past', params: {}, value: null as unknown, length: null as number },
         n: { group: 'random', method: 'number', params: {}, value: null as unknown, length: null as number }
      };
      const sql = toSqlRow(dialect, { row, fields: { m: 'VARCHAR', s: 'VARCHAR', d: 'DATETIME', n: 'INT' } }, {
         m: null, s: 'O\'Hara', d: new Date(2024, 0, 2, 3, 4, 5, 6), n: 7
      }, () => Buffer.alloc(0));

      expect(sql).toEqual({ m: 'NULL', s: '\'O\\\'Hara\'', d: '\'2024-01-02 03:04:05.006000\'', n: '7' });
   });
});

describe('foreign keys', () => {
   const fkRow = { group: 'foreign', method: 'existing', params: { refSchema: 's', refTable: 'store', refField: 'store_id' }, value: null as unknown, length: null as number };

   it('picks every value among the existing ones of the referenced table', async () => {
      const rows = await generateRowValues({ row: { store_id: fkRow }, fields: { store_id: 'INT' }, locale: 'en' }, 20, { store_id: [1, 2] });
      expect(rows).toHaveLength(20);
      for (const row of rows)
         expect([1, 2]).toContain(row.store_id);
   });

   it('renders the picked values as typed values', () => {
      const { dialect } = offlineClient('mysql');
      expect(toSqlRow(dialect, { row: { s: fkRow }, fields: { s: 'VARCHAR' } }, { s: 'A1' }, () => Buffer.alloc(0)))
         .toEqual({ s: '\'A1\'' });
   });
});
