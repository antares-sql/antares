import { describe, expect, it } from 'vitest';

import { formatRows, isLargeExport, LARGE_EXPORT_ROWS } from '../../../src/renderer/libs/exportRows';

describe('formatRows', () => {
   const content = [{ id: 1, value: 1e-7, big: 1.5e21 }];

   it('writes CSV numbers without scientific notation', () => {
      expect(formatRows({ type: 'csv', content, table: 't' }))
         .toBe(`id;value;big\n1;0.0000001;15${'0'.repeat(20)}`);
   });

   it('writes Markdown numbers without scientific notation', () => {
      expect(formatRows({ type: 'md', content, table: 't' }).split('\n')[2])
         .toContain('| 0.0000001 |');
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
