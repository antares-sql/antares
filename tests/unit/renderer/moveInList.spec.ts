import { describe, expect, it } from 'vitest';

import { canMoveInList, moveInList } from '@/libs/moveInList';

describe('moveInList', () => {
   it('moves an item one place up or down in the same list', () => {
      const list = ['a', 'b', 'c'];
      moveInList(list, 'b', -1);
      expect(list).toEqual(['b', 'a', 'c']);
      moveInList(list, 'b', 1);
      expect(list).toEqual(['a', 'b', 'c']);
   });

   it('stops at the ends, and at the first free position', () => {
      const list = ['a', 'b', 'c'];
      expect(canMoveInList(list, 'a', -1)).toBe(false);
      expect(canMoveInList(list, 'c', 1)).toBe(false);
      expect(canMoveInList(list, 'b', -1, 1)).toBe(false);
      expect(canMoveInList(list, 'x', 1)).toBe(false);
      moveInList(list, 'a', -1);
      moveInList(list, 'c', 1);
      moveInList(list, 'x', 1);
      expect(list).toEqual(['a', 'b', 'c']);
   });
});
