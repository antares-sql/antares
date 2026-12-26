import { TableCount } from 'common/interfaces/tableApis';
import { uidGen } from 'common/libs/uidGen';
import { onScopeDispose, ref } from 'vue';

import Schema from '@/ipc-api/Schema';
import Tables from '@/ipc-api/Tables';
import { useNotificationsStore } from '@/stores/notifications';

/** Rows are counted by themselves up to this number (then an estimate, or "> 100,000"), to bound the count on huge tables */
export const AUTO_COUNT_LIMIT = 100000;

export interface TotalParams {
   schema: string;
   table: string;
   isView: boolean;
   /** WHERE clauses of the applied filters */
   where: string[];
}

/** Total rows of a table tab, or of its filters: counted by itself when they are few, all of them on demand */
export function useTableTotal (uid: string) {
   const { addNotification } = useNotificationsStore();

   const total = ref<TableCount>(null);
   /** All the rows are being counted, on demand */
   const isCounting = ref(false);
   /** An answer to an older request is ignored */
   let request = 0;
   /** The rows may have changed since the last count: another page or order doesn't need a new one */
   let isStale = true;
   let countUid: string = null;

   const count = async (params: TotalParams & { limit?: number; tabUid?: string }) => {
      const current = ++request;
      let message: string;

      try {
         const { status, response } = await Tables.getTableCount({ uid, ...params });
         if (current !== request) return false;
         if (status === 'success') {
            total.value = response;
            isStale = false;
            return true;
         }
         message = String(response);
      }
      catch (err) {
         if (current !== request) return false;
         message = err.stack;
      }
      addNotification({ status: 'error', message });
      return false;
   };

   /** The count that follows the reading of the rows. It doesn't disturb a count of all the rows */
   const update = async (params: TotalParams) => {
      if (isStale && !isCounting.value) await count({ ...params, limit: AUTO_COUNT_LIMIT });
   };

   const countAll = async (params: TotalParams) => {
      if (isCounting.value) return;
      const tabUid = uidGen('T');
      countUid = tabUid;
      isCounting.value = true;
      await count({ ...params, tabUid });
      if (countUid === tabUid) isCounting.value = false;
   };

   /** Stops the count of all the rows, on the server too where the engine can */
   const cancel = () => {
      if (!isCounting.value) return;
      request++;
      isCounting.value = false;
      Schema.killTabQuery({ uid, tabUid: countUid });
      countUid = null;
   };

   /** The rows are read again: they may be more or less than before */
   const invalidate = () => {
      isStale = true;
   };

   /** Other filters, or another table: the old total is not theirs */
   const reset = () => {
      cancel();
      request++;
      total.value = null;
      isStale = true;
   };

   onScopeDispose(cancel);

   return { total, isCounting, update, countAll, cancel, invalidate, reset };
}
