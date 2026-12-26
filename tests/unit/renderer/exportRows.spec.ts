import { describe, expect, it } from 'vitest';

import { DEFAULT_CSV_OPTIONS, isCsvOptions } from '../../../src/common/libs/exportRows';
import { formatRows, isLargeExport, LARGE_EXPORT_ROWS } from '../../../src/renderer/libs/exportRows';

describe('formatRows', () => {
   const content = [{ id: 1, value: 1e-7, big: 1.5e21 }];

   it('writes CSV numbers without scientific notation', () => {
      expect(formatRows({ type: 'csv', content, table: 't' }))
         .toBe(`id;value;big\n1;0.0000001;15${'0'.repeat(20)}`);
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
