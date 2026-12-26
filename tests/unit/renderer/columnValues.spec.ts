import { describe, expect, it } from 'vitest';

import { canCopyValues, columnValues } from '../../../src/renderer/libs/columnValues';

describe('columnValues', () => {
   const sql = (values: unknown[], type: string, client: 'mysql' | 'pg' | 'mssql' | 'sqlite' = 'pg') => columnValues(values, 'sql', { type }, client);

   it('lists numbers for an IN, with the repeated values and without NULLs', () => {
      expect(sql([3, 1, null, 3, undefined, 2], 'INT')).toEqual({ text: '3, 1, 3, 2', count: 4 });
      expect(sql(['18446744073709551615', '12345678901234567.1234567890'], 'DECIMAL').text).toBe('18446744073709551615, 12345678901234567.1234567890');
      expect(sql([1e-7], 'DOUBLE').text).toBe('0.0000001');
      expect(sql([null], 'INT')).toEqual({ text: '', count: 0 });
   });

   it('quotes what is not a number in a numeric column', () => {
      expect(sql(['$1.50'], 'MONEY').text).toBe('\'$1.50\'');
      expect(sql([5, '1) OR (1=1'], 'INTEGER', 'sqlite').text).toBe('5, \'1) OR (1=1\'');
      expect(sql([NaN], 'REAL').text).toBe('\'NaN\'');
   });

   it('quotes texts and dates as the engine wants', () => {
      expect(sql(['apple', 'l\'uva', '', '7'], 'VARCHAR').text).toBe('\'apple\', \'l\'\'uva\', \'\', \'7\'');
      expect(sql(['a\\b'], 'VARCHAR', 'mysql').text).toMatch(/^(['"])a\\\\b\1$/);
      expect(sql(['è'], 'NVARCHAR', 'mssql').text).toBe('N\'è\'');
      expect(sql(['2024-05-01', '2024-05-01'], 'DATE')).toEqual({ text: '\'2024-05-01\', \'2024-05-01\'', count: 2 });
      expect(sql([[1, null], [['a[0]', 'l\'uva']]], 'INTEGER').text).toBe('\'{1,NULL}\', \'{{"a[0]","l\'\'uva"}}\'');
      expect(sql([[1, 2]], 'JSONB').text).toBe('\'[1,2]\'');
      expect(sql([true, false], 'BOOL').text).toBe('true, false');
   });

   it('writes every value on a line, NULL as an empty one', () => {
      expect(columnValues([1, null, 1, 'x y'], 'lines', { type: 'VARCHAR' }, 'pg')).toEqual({ text: '1\n\n1\nx y', count: 4 });
      const long = 'x'.repeat(1000);
      expect(columnValues([long], 'lines', { type: 'TEXT' }, 'pg').text).toBe(long);
      expect(columnValues([{ a: 1 }], 'lines', { type: 'JSON' }, 'pg').text).toBe('{"a":1}');
   });

   it('leaves out binary and spatial columns', () => {
      expect(['BLOB', 'binary', 'BYTEA', 'POINT'].map(type => canCopyValues(type, []))).toEqual([false, false, false, false]);
      expect(['INT', 'TEXT', 'UUID', undefined].map(type => canCopyValues(type, [null, 1]))).toEqual([true, true, true, true]);
      // An expression of MySQL: binary values in a column of text
      expect(canCopyValues('VARCHAR', [null, new Uint8Array([0, 255])])).toBe(false);
      expect(canCopyValues('BIT', [new Uint8Array([1])])).toBe(true);
   });
});
