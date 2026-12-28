import { TableField, TableForeign, TableIndex } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { fieldMarks, TableStructure } from '@/libs/tableChanges';

const field = (name: string, extra: Partial<TableField> = {}) => ({
   _antares_id: `id_${name}`, name, type: 'INT', numLength: 11, nullable: false, default: null, ...extra
} as TableField);

const saved: TableStructure = {
   fields: ['id', 'title', 'year', 'notes'].map(name => field(name)),
   indexes: [{ _antares_id: 'pk', name: 'PRIMARY', type: 'PRIMARY', fields: ['id'] } as TableIndex],
   foreigns: [{ _antares_id: 'fk', constraintName: 'fk', field: 'year', refTable: 'years', refField: 'id' } as TableForeign]
};

/** Marks after an edit, readable: `cells` as a list */
const marksOf = (edit: (local: TableStructure) => void) => {
   const local: TableStructure = JSON.parse(JSON.stringify(saved));
   edit(local);
   return Object.fromEntries([...fieldMarks(saved, local)].map(([id, { cells, ...rest }]) => [id.replace('id_', ''), { cells: [...cells], ...rest }]));
};

describe('fieldMarks', () => {
   it('has nothing to mark when nothing changed', () => {
      expect(marksOf(() => null)).toEqual({});
   });

   it('marks only the cells changed, not values that are the same for the save', () => {
      expect(marksOf(({ fields }) => {
         fields[1].comment = 'text';
         fields[1].nullable = true;
         fields[2].comment = '';
         fields[2].numLength = '11' as unknown as number;
         fields[3].type = 'VARCHAR';
         fields[3].numLength = null;
         fields[3].charLength = 20;
      })).toEqual({ title: { cells: ['nullable', 'comment'] }, notes: { cells: ['type', 'length'] } });
   });

   it('marks as default what its cell shows', () => {
      expect(marksOf(({ fields }) => {
         fields[0].autoIncrement = true;
         fields[1].default = '\'\'';
         fields[2].generated = 'a + 1';
      })).toEqual({ id: { cells: ['default'] }, title: { cells: ['default'] }, year: { cells: ['default'] } });
   });

   it('marks a new field, and only it', () => {
      expect(marksOf(({ fields }) => fields.splice(1, 0, field('new')))).toEqual({ new: { isAdded: true, cells: [] } });
   });

   it('marks the field moved, not the ones it passed', () => {
      expect(marksOf(({ fields }) => fields.unshift(fields.pop()))).toEqual({ notes: { cells: ['order'] } });
   });

   it('tells where fields were removed', () => {
      expect(marksOf(({ fields }) => fields.splice(1, 2))).toEqual({ notes: { cells: [], removedAbove: ['title', 'year'] } });
      expect(marksOf(({ fields }) => fields.splice(2, 2))).toEqual({ title: { cells: [], removedBelow: ['year', 'notes'] } });
      expect(marksOf(({ fields }) => fields.splice(0, 4))).toEqual({});
   });

   it('marks the keys of a field, not when it was only renamed', () => {
      expect(marksOf(({ indexes, foreigns }) => {
         indexes[0].fields.push('title');
         foreigns.pop();
      })).toEqual({ title: { cells: ['keys'] }, year: { cells: ['keys'] } });
      expect(marksOf(({ fields, indexes }) => {
         fields[0].name = 'code';
         indexes[0].fields = ['code'];
      })).toEqual({ id: { cells: ['name'] } });
   });
});
