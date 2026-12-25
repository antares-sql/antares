import { TableField } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { isSameValue, originalRow, RowEdits, toRowChanges, withCellEdit } from '@/libs/rowEdits';

const edit = (original: unknown, content: unknown, type = 'VARCHAR') => ({ field: 'name', type, content, original });

describe('row edits of the grid', () => {
   it('tells NULL from an empty text and compares values as they are shown', () => {
      expect(isSameValue(null, '', 'VARCHAR')).toBe(false);
      expect(isSameValue(null, null, 'VARCHAR')).toBe(true);
      expect(isSameValue(10, '10', 'INT')).toBe(true);
      expect(isSameValue('null', null, 'VARCHAR')).toBe(false);
      expect(isSameValue('C:\\a.png', 'C:\\a.png', 'BLOB')).toBe(false);
   });

   it('keeps the first original value, and forgets a cell back to it', () => {
      const first = withCellEdit({}, 'name', edit('a', 'b'));
      const second = withCellEdit(first, 'name', edit('b', 'c'));
      expect(second.name).toMatchObject({ original: 'a', content: 'c' });
      expect(withCellEdit(second, 'name', edit('c', 'a'))).toEqual({});
   });

   it('finds the row by its original values, named as the columns of the table', () => {
      const edits: RowEdits = { 't.id': { field: 'id', type: 'INT', content: 9, original: 1 } };
      const row = { 't.id': 9, 't.at': new Date(2026, 0, 2, 3, 4, 5), _antares_id: 'x' };
      expect(originalRow(row, edits)['t.id']).toBe(1);
      const fields = { 't.id': { name: 'id' }, 't.at': { name: 'at', datePrecision: 0 } } as unknown as Record<string, TableField>;
      expect(toRowChanges(row, edits, fields, original => original['t.id'])).toEqual({
         id: 1,
         orgRow: { id: 1, at: '2026-01-02 03:04:05' },
         cells: [{ field: 'id', type: 'INT', content: 9 }]
      });
   });
});
