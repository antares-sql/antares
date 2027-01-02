import { describe, expect, it } from 'vitest';

import { isFieldChanged } from '@/libs/unsavedMarks';
import { userTypeMarks } from '@/libs/userTypeChanges';

describe('marks of the changed fields of an element', () => {
   it('compares the values as they are shown', () => {
      const original = { name: 'f', length: 10, comment: null as string, missing: NaN, parameters: [{ name: 'a' }] };
      const same = { name: 'f', length: '10' as never, comment: '', missing: null as never, parameters: [{ name: 'a' }] };
      for (const field of Object.keys(original) as (keyof typeof original)[]) expect(isFieldChanged(original, same, field)).toBe(false);
      expect(isFieldChanged(original, { ...original, name: 'g' }, 'name')).toBe(true);
      expect(isFieldChanged(original, { ...original, parameters: [] }, 'parameters')).toBe(true);
      expect(isFieldChanged(null, original, 'name')).toBe(false);
   });
});

describe('marks of the items of a type', () => {
   const attribute = (name: string, type: string) => ({ name, type, oldName: name });
   const saved = [attribute('a', 'integer'), attribute('b', 'numeric(8,2)'), attribute('c', 'text')];
   const cells = (local: Parameters<typeof userTypeMarks>[1]) => userTypeMarks(saved, local).map(mark => [...mark.cells]);

   it('has nothing to mark without changes', () => {
      expect(userTypeMarks(saved, saved)).toEqual(saved.map(() => ({ cells: new Set() })));
   });

   it('marks only the changed cells', () => {
      expect(cells([{ ...saved[0], name: 'z' }, { ...saved[1], type: 'numeric(8,3)' }, { ...saved[2], type: 'text[]' }])).toEqual([['name'], ['length'], ['isArray']]);
      expect(cells([{ ...saved[0], type: 'bigint' }, saved[1], saved[2]])).toEqual([['type'], [], []]);
   });

   it('marks the added items, also with the name of a removed one', () => {
      const marks = userTypeMarks(saved, [saved[0], saved[1], { name: 'c', type: 'text' }]);
      expect(marks.map(({ isAdded }) => !!isAdded)).toEqual([false, false, true]);
      expect(marks[1].removedBelow).toEqual(['c']);
   });

   it('marks where items were removed', () => {
      expect(userTypeMarks(saved, [saved[2]])[0].removedAbove).toEqual(['a', 'b']);
      expect(userTypeMarks(saved, [saved[0]])[0].removedBelow).toEqual(['b', 'c']);
      expect(userTypeMarks(saved, [])).toEqual([]);
   });

   it('marks the clause of a check', () => {
      const check = { name: 'positive', clause: 'VALUE > 0', oldName: 'positive' };
      expect([...userTypeMarks([check], [{ ...check, clause: 'VALUE > 1' }])[0].cells]).toEqual(['clause']);
   });
});
