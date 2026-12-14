import { describe, expect, it } from 'vitest';
import { nextTick, ref } from 'vue';

import { useConfirmValidation } from '@/composables/useConfirmValidation';

interface Item { id: string; fields: string[]; table?: string }

const setup = (items: Item[]) => {
   const proxy = ref(items);
   const validation = useConfirmValidation(
      proxy,
      (item: Item) => [!item.fields.length && 'fields', !item.table && 'table'].filter(Boolean) as string[],
      () => 'Complete the highlighted fields'
   );
   return { proxy, ...validation };
};

describe('confirm validation of table structure modals', () => {
   it('confirms when every item is complete, without showing problems', () => {
      const { firstIncomplete, hasProblem, proxy } = setup([{ id: 'a', fields: ['x'], table: 't' }]);

      expect(firstIncomplete()).toBeNull();
      expect(hasProblem(proxy.value[0])).toBe(false);
   });

   it('shows problems only after a refused confirm', () => {
      const { firstIncomplete, hasProblem, proxy } = setup([
         { id: 'a', fields: ['x'], table: 't' },
         { id: 'b', fields: [], table: '' }
      ]);

      expect(hasProblem(proxy.value[1])).toBe(false);
      expect(firstIncomplete()?.id).toBe('b');
      expect(hasProblem(proxy.value[1])).toBe(true);
      expect(hasProblem(proxy.value[1], 'fields')).toBe(true);
      expect(hasProblem(proxy.value[1], 'table')).toBe(true);
      expect(hasProblem(proxy.value[0])).toBe(false);
   });

   it('updates the problems while the item is fixed', () => {
      const { firstIncomplete, hasProblem, proxy } = setup([{ id: 'b', fields: [], table: 't' }]);

      firstIncomplete();
      proxy.value[0].fields.push('x');

      expect(hasProblem(proxy.value[0])).toBe(false);
      expect(firstIncomplete()).toBeNull();
   });

   it('announces every refused confirm, also when the text is the same', async () => {
      const { firstIncomplete, alertText } = setup([{ id: 'b', fields: [], table: 't' }]);

      firstIncomplete();
      expect(alertText.value).toBe('');
      await nextTick();
      expect(alertText.value).toBe('Complete the highlighted fields');

      firstIncomplete();
      expect(alertText.value).toBe('');
      await nextTick();
      expect(alertText.value).toBe('Complete the highlighted fields');
   });
});
