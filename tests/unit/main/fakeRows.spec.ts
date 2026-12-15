import { describe, expect, it } from 'vitest';

import { displayRow, generateRowValues, toSqlRow } from '../../../src/main/libs/fakeRows';
import { offlineClient } from '../../helpers/offlineClient';

const manual = (value: unknown) => ({ group: 'manual', method: null as string, params: {}, value, length: null as number });

describe('generateRowValues', () => {
   it('repeats manual values and runs generators with their params', () => {
      const rows = generateRowValues({
         row: { a: manual('x'), b: { group: 'random', method: 'number', params: { min: '5', max: '5' }, value: null, length: null } },
         fields: { a: 'VARCHAR', b: 'INT' },
         locale: 'en'
      }, 3);

      expect(rows).toEqual([{ a: 'x', b: 5 }, { a: 'x', b: 5 }, { a: 'x', b: 5 }]);
   });

   it('cuts generated strings to the column length', () => {
      const rows = generateRowValues({
         row: { s: { group: 'lorem', method: 'sentence', params: {}, value: null, length: 3 } },
         fields: { s: 'VARCHAR' },
         locale: 'en'
      }, 10);

      for (const row of rows)
         expect((row.s as string).length).toBeLessThanOrEqual(3);
   });

   it('uses the language of the fake data', () => {
      const rows = generateRowValues({
         row: { n: { group: 'name', method: 'firstName', params: {}, value: null, length: null } },
         fields: { n: 'VARCHAR' },
         locale: 'ja'
      }, 5);

      expect(rows.some(row => /[^ -~]/.test(row.n as string))).toBe(true);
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

      expect(sql).toEqual({ m: 'NULL', s: '\'O\\\'Hara\'', d: '\'2024-01-02 03:04:05.006000\'', n: 7 });
   });
});
