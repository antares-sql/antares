import { describe, expect, it } from 'vitest';

import { toggleSelection } from '../../../src/renderer/libs/selectValues';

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
