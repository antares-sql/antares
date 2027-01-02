import { describe, expect, it } from 'vitest';

import { customValue, toggleSelection, withUsedTypes } from '../../../src/renderer/libs/selectValues';

describe('multiple choice of a select', () => {
   it('adds a value at the end, so the ones already chosen keep their place', () => {
      expect(toggleSelection(['b', 'a'], 'c')).toEqual(['b', 'a', 'c']);
   });

   it('removes a chosen value', () => {
      expect(toggleSelection(['b', 'a', 'c'], 'a')).toEqual(['b', 'c']);
   });

   it('no value yet → a list with that value', () => {
      expect(toggleSelection(undefined, 'a')).toEqual(['a']);
      expect(toggleSelection(null, 1)).toEqual([1]);
   });

   it('never changes the list it gets', () => {
      const values = ['a'];
      toggleSelection(values, 'b');
      expect(values).toEqual(['a']);
   });
});

describe('custom value of a select', () => {
   it('is the typed text, without spaces around', () => {
      expect(customValue(' aws-i-1 ', ['db'])).toBe('aws-i-1');
      expect(customValue('d', ['db'])).toBe('d');
   });

   it('is not offered when empty or already an option', () => {
      expect(customValue('  ', ['db'])).toBeNull();
      expect(customValue(undefined, [])).toBeNull();
      expect(customValue('db', ['db'])).toBeNull();
   });
});

describe('withUsedTypes', () => {
   it('offers also the types in use that are not in the lists', () => {
      const groups = [{ group: 'integer', types: [{ name: 'INTEGER' }] }];
      expect(withUsedTypes(groups, ['INTEGER', 'INTEGER[]', null, undefined, 'INTEGER[]'])).toEqual([{ name: 'INTEGER[]' }, ...groups]);
   });
});
