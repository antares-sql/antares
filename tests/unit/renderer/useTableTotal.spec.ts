import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';

import { AUTO_COUNT_LIMIT, useTableTotal } from '../../../src/renderer/composables/useTableTotal';

const api = vi.hoisted(() => ({
   answers: [] as ((value: unknown) => void)[],
   count: vi.fn(),
   kill: vi.fn(),
   notify: vi.fn()
}));

vi.mock('@/ipc-api/Tables', () => ({ default: { getTableCount: api.count } }));
vi.mock('@/ipc-api/Schema', () => ({ default: { killTabQuery: api.kill } }));
vi.mock('@/stores/notifications', () => ({ useNotificationsStore: () => ({ addNotification: api.notify }) }));

const params = { schema: 's', table: 't', isView: false, where: [] as string[] };
const estimate = { count: 5000000, type: 'estimate' };
const exact = { count: 4812300, type: 'exact' };
const answer = (index: number, response: unknown, status = 'success') => api.answers[index]({ status, response });

describe('useTableTotal', () => {
   beforeEach(() => {
      api.answers = [];
      api.count.mockReset().mockImplementation(() => new Promise(resolve => api.answers.push(resolve)));
      api.kill.mockReset();
      api.notify.mockReset();
   });

   it('counts once, again only after the rows are read again', async () => {
      const { total, update, invalidate } = useTableTotal('c');
      const first = update(params);
      expect(api.count).toHaveBeenCalledWith({ uid: 'c', ...params, limit: AUTO_COUNT_LIMIT });
      answer(0, estimate);
      await first;
      expect(total.value).toEqual(estimate);

      await update(params);
      expect(api.count).toHaveBeenCalledTimes(1);

      invalidate();
      update(params);
      expect(api.count).toHaveBeenCalledTimes(2);
   });

   it('keeps the count of all the rows, also when the rows are read again meanwhile', async () => {
      const { total, isCounting, update, countAll, invalidate } = useTableTotal('c');
      const counting = countAll(params);
      expect(isCounting.value).toBe(true);
      expect(api.count.mock.calls[0][0].limit).toBeUndefined();

      invalidate();
      await update(params);
      expect(api.count).toHaveBeenCalledTimes(1);

      answer(0, exact);
      await counting;
      expect(isCounting.value).toBe(false);
      expect(total.value).toEqual(exact);
   });

   it('cancels the count: the old total stays and the error of the server is not shown', async () => {
      const { total, isCounting, update, countAll, cancel } = useTableTotal('c');
      const first = update(params);
      answer(0, estimate);
      await first;

      const counting = countAll(params);
      cancel();
      expect(isCounting.value).toBe(false);
      expect(api.kill).toHaveBeenCalledWith({ uid: 'c', tabUid: api.count.mock.calls[1][0].tabUid });

      // Another count before the answer to the first one
      const again = countAll(params);
      answer(1, 'interrupted', 'error');
      await counting;
      expect(isCounting.value).toBe(true);
      expect(total.value).toEqual(estimate);
      expect(api.notify).not.toHaveBeenCalled();

      answer(2, exact);
      await again;
      expect(total.value).toEqual(exact);
   });

   it('forgets the total of other filters, and a count still running', async () => {
      const { total, isCounting, countAll, reset } = useTableTotal('c');
      const counting = countAll(params);
      reset();
      expect(isCounting.value).toBe(false);
      expect(api.kill).toHaveBeenCalledTimes(1);
      answer(0, exact);
      await counting;
      expect(total.value).toBe(null);
   });

   it('stops the count when the tab is closed', () => {
      const scope = effectScope();
      scope.run(() => useTableTotal('c').countAll(params));
      scope.stop();
      expect(api.kill).toHaveBeenCalledTimes(1);
   });

   it('shows the error of a failed count', async () => {
      const { isCounting, countAll } = useTableTotal('c');
      const counting = countAll(params);
      answer(0, 'no permission', 'error');
      await counting;
      expect(isCounting.value).toBe(false);
      expect(api.notify).toHaveBeenCalledWith({ status: 'error', message: 'no permission' });
   });
});
