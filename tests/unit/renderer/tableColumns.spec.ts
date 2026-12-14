import { TableField } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { columnsToHideAll, columnsToShowOnly, hiddenColumnRuns, omitColumns } from '@/libs/tableColumns';

const fields = [
   { name: 'id', key: 'pri' },
   { name: 'a' },
   { name: 'b' },
   { name: 'c' }
] as TableField[];

describe('tableColumns', () => {
   it('hide all keeps the primary key, or the first column', () => {
      expect(columnsToHideAll(fields)).toEqual(['a', 'b', 'c']);
      expect(columnsToHideAll(fields.slice(1))).toEqual(['b', 'c']);
   });

   it('show only keeps the column and the primary key', () => {
      expect(columnsToShowOnly(fields, 'b')).toEqual(['a', 'c']);
   });

   it('groups hidden columns by position', () => {
      expect(hiddenColumnRuns(fields, new Set(['a', 'b']))).toEqual({ before: { c: ['a', 'b'] }, after: [] });
      expect(hiddenColumnRuns(fields, new Set(['id', 'c']))).toEqual({ before: { a: ['id'] }, after: ['c'] });
   });

   it('omits hidden keys from rows', () => {
      const rows = [{ id: 1, a: 'x', b: 'y' }];
      expect(omitColumns(rows, new Set(['a']))).toEqual([{ id: 1, b: 'y' }]);
      expect(rows[0]).toHaveProperty('a');
      expect(omitColumns(rows, new Set())).toBe(rows);
   });
});
