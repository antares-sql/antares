import { TableField } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { DEFAULT_CSV_OPTIONS, isCsvOptions } from '../../../src/common/libs/exportRows';
import { exportedNames, formatRows, isLargeExport, LARGE_EXPORT_ROWS, withNames } from '../../../src/renderer/libs/exportRows';

describe('formatRows', () => {
   const content = [{ id: 1, value: 1e-7, big: 1.5e21 }];

   it('writes CSV numbers without scientific notation', () => {
      expect(formatRows({ type: 'csv', content, table: 't' }))
         .toBe(`id;value;big\n1;0.0000001;15${'0'.repeat(20)}`);
   });

   it('writes the bytes in hexadecimal, as the window and the main process have them', () => {
      for (const b of [Buffer.from([0, 171]), new Uint8Array([0, 171])]) {
         const rows = [{ b, e: b.subarray(0, 0), n: null as unknown }];
         expect(formatRows({ type: 'csv', content: rows, table: 't' })).toBe('b;e;n\n0x00AB;0x;');
         expect(JSON.parse(formatRows({ type: 'json', content: rows, table: 't' }))).toEqual([{ b: '0x00AB', e: '0x', n: null }]);
         expect(formatRows({ type: 'php', content: rows, table: 't' })).toContain('\'b\' => \'0x00AB\'');
         expect(formatRows({ type: 'md', content: rows, table: 't' })).toContain('| 0x00AB | 0x  | NULL |');
      }
   });

   it('quotes only CSV headers containing a separator, quote or line break', () => {
      const rows = [{ 中文: 1, 'a;b': 2, 'a,b': 3, 'a"b': 4, 'a\rb': 5, 'a\nb': 6 }];
      expect(formatRows({ type: 'csv', content: rows, table: 't' }))
         .toBe('中文;"a;b";a,b;"a""b";"a\rb";"a\nb"\n1;2;3;4;5;6');
   });

   it('uses the configured CSV delimiters for headers', () => {
      const rows = [{ 'a,b': 1, 'it\'s': 2, 'a;b': 3 }];
      const csvOptions = { header: true, fieldDelimiter: ',', linesTerminator: '\\n', stringDelimiter: 'single' };
      expect(formatRows({ type: 'csv', content: rows, table: 't', csvOptions }))
         .toBe('\'a,b\',\'it\'\'s\',a;b\n1,2,3');
      expect(formatRows({ type: 'csv', content: rows, table: 't', csvOptions: { ...csvOptions, stringDelimiter: '' } }))
         .toBe('a,b,it\'s,a;b\n1,2,3');
   });

   it('quotes a tab in a CSV header when the field delimiter is a tab', () => {
      const csvOptions = { ...DEFAULT_CSV_OPTIONS, fieldDelimiter: '\\t' };
      expect(formatRows({ type: 'csv', content: [{ 'a\tb': 1, c: 2 }], table: 't', csvOptions }))
         .toBe('"a\tb"\tc\n1\t2');
   });

   it('doubles the string delimiter inside CSV texts', () => {
      const rows = [{ id: 1, text: 'say "hi"; it\'s ok' }];
      expect(formatRows({ type: 'csv', content: rows, table: 't' }))
         .toBe('id;text\n1;"say ""hi""; it\'s ok"');

      const csvOptions = { header: false, fieldDelimiter: ',', linesTerminator: '\\n' };
      expect(formatRows({ type: 'csv', content: rows, table: 't', csvOptions: { ...csvOptions, stringDelimiter: 'single' } }))
         .toBe('1,\'say "hi"; it\'\'s ok\'');
      expect(formatRows({ type: 'csv', content: rows, table: 't', csvOptions: { ...csvOptions, stringDelimiter: '' } }))
         .toBe('1,say "hi"; it\'s ok');
   });

   it('writes a tab for the \\t typed as CSV field delimiter', () => {
      const csvOptions = { ...DEFAULT_CSV_OPTIONS, fieldDelimiter: '\\t' };
      expect(formatRows({ type: 'csv', content: [{ id: 1, text: 'C:\\temp' }], table: 't', csvOptions }))
         .toBe('id\ttext\n1\t"C:\\temp"');
   });

   it('writes JSON and array values of a CSV as JSON', () => {
      expect(formatRows({ type: 'csv', content: [{ doc: { a: 1 }, tags: ['x', 'y;z'], none: null }], table: 't' }))
         .toBe('doc;tags;none\n"{""a"":1}";"[""x"",""y;z""]";');
   });

   it('writes Markdown numbers without scientific notation', () => {
      expect(formatRows({ type: 'md', content, table: 't' }).split('\n')[2])
         .toContain('| 0.0000001 |');
   });

   it('escapes the table name in every INSERT', () => {
      const fields = { id: { type: 'INT', datePrecision: 0 } };
      expect(formatRows({ type: 'sql', content: [{ id: 1 }, { id: 2 }], table: 'a"b', client: 'pg', fields }))
         .toBe('INSERT INTO "a""b" ("id") VALUES (1);\nINSERT INTO "a""b" ("id") VALUES (2);');
   });

   it('names the PHP variable after the table', () => {
      expect(formatRows({ type: 'php', content, table: 'my-table' })).toMatch(/^<\?php\n\$my_table = \[/);
   });
});

describe('isLargeExport', () => {
   it('warns from the threshold, and when the count is unknown', () => {
      expect(isLargeExport(null)).toBe(false);
      expect(isLargeExport({ count: LARGE_EXPORT_ROWS - 1, estimate: true, capped: false })).toBe(false);
      expect(isLargeExport({ count: LARGE_EXPORT_ROWS, estimate: true, capped: false })).toBe(true);
      expect(isLargeExport({ count: null, estimate: true, capped: false })).toBe(true);
   });
});

describe('names of the exported columns', () => {
   const names = (fields: Record<string, string>) => exportedNames(Object.fromEntries(Object.entries(fields).map(([key, name]) => [key, name ? { name } as TableField : undefined])));

   it('leaves out the table of the keys, also when a computed column has none', () => {
      expect([...names({ 'users.id': 'id', '.n': 'n', total: 'total' }).values()]).toEqual(['id', 'n', 'total']);
   });

   it('keeps every column when tables have the same names', () => {
      const columns = names({ 'a.id': 'id', 'b.id': 'id', 'b.id_2': 'id_2' });
      expect(withNames({ 'a.id': 1, 'b.id': 2, 'b.id_2': 3 }, columns)).toEqual({ id: 1, id_3: 2, id_2: 3 });
   });

   it('keeps the names with a dot, also in SQL', () => {
      const columns = names({ 'items.price.eur': 'price.eur', unknown: undefined });
      expect([...columns.values()]).toEqual(['price.eur', 'unknown']);
      const content = [withNames({ 'items.price.eur': 1 }, columns)];
      expect(formatRows({ type: 'sql', content, table: 'items', client: 'mysql', fields: { 'price.eur': { type: 'INT', datePrecision: null } } }))
         .toBe('INSERT INTO `items` (`price.eur`) VALUES (1);');
   });
});

describe('isCsvOptions', () => {
   it('accepts the options of the dialog', () => {
      expect(isCsvOptions(DEFAULT_CSV_OPTIONS)).toBe(true);
      expect(isCsvOptions({ header: false, fieldDelimiter: '\\t', linesTerminator: '\\r\\n', stringDelimiter: '' })).toBe(true);
   });

   it('refuses what would break the next exports', () => {
      for (const value of [null, undefined, 'csv', {}, { ...DEFAULT_CSV_OPTIONS, fieldDelimiter: '' }, { ...DEFAULT_CSV_OPTIONS, linesTerminator: '' }, { ...DEFAULT_CSV_OPTIONS, stringDelimiter: 'x' }, { ...DEFAULT_CSV_OPTIONS, header: 1 }])
         expect(isCsvOptions(value)).toBe(false);
   });
});
