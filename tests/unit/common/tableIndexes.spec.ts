import { groupTableIndexes, renameIndexColumn } from 'common/libs/tableIndexes';
import { describe, expect, it } from 'vitest';

const rows = [
   { name: 'i', column: 'a', type: 'INDEX', indexType: 'NONCLUSTERED', include: ['c', 'd'] },
   { name: 'i', column: 'b', type: 'INDEX', indexType: 'NONCLUSTERED', include: ['c', 'd'], descending: true },
   { name: 'pk', column: 'a', type: 'PRIMARY', indexType: 'CLUSTERED' }
];

describe('table indexes', () => {
   it('groups the rows by index, in order, with descending and included columns', () => {
      expect(groupTableIndexes(rows)).toEqual([
         { name: 'i', type: 'INDEX', indexType: 'NONCLUSTERED', fields: ['a', 'b'], descending: ['b'], include: ['c', 'd'] },
         { name: 'pk', type: 'PRIMARY', indexType: 'CLUSTERED', fields: ['a'] }
      ]);
   });

   it('renames a column wherever an index has it, and not in the rows read', () => {
      const indexes = groupTableIndexes(rows);
      renameIndexColumn(indexes, 'b', 'x');
      renameIndexColumn(indexes, 'd', 'y');
      expect(indexes[0]).toMatchObject({ fields: ['a', 'x'], descending: ['x'], include: ['c', 'y'] });
      expect(indexes[1].fields).toEqual(['a']);
      expect(rows[0].include).toEqual(['c', 'd']);
   });
});
