import { TableDeleteParams, TableRowsUpdateParams, TableUpdateParams } from 'common/interfaces/tableApis';
import { Component, Ref, ref } from 'vue';

import { useBusyElements } from '@/composables/useBusyElements';
import Tables from '@/ipc-api/Tables';
import { ExportFormat } from '@/libs/exportRows';
import { useNotificationsStore } from '@/stores/notifications';
const { addNotification } = useNotificationsStore();

export function useResultTables (uid: string, reloadTable: () => void) {
   const queryTable: Ref<Component & {
      resetSort: () => void;
      resizeResults: () => void;
      refreshScroller: () => void;
      downloadTable: (format: ExportFormat, fileName: string) => void;
      copyTable: (format: ExportFormat, fileName: string) => void;
      resultsetIndex: number;
      applyUpdate: (payload: TableUpdateParams) => void;
      editsSaved: () => void;
      guardEdits: (action: () => void) => void;
      canSaveEdits: () => boolean;
      /** Changed cells not saved yet */
      editsCount: number;
   }> = ref(null);
   const isQuering = ref(false);
   const { busyReason } = useBusyElements();

   /** Rows of a table in use by a background task can't change: says why */
   const isBusy = (payload: { schema: string; table: string }) => {
      const reason = busyReason({ uid, schema: payload.schema, table: payload.table }, 'edit-rows');
      if (reason) addNotification({ status: 'warning', message: reason });
      return !!reason;
   };

   async function updateField (payload: TableUpdateParams) {
      if (isBusy(payload)) return;
      isQuering.value = true;

      const params = {
         uid: uid,
         ...payload
      };

      try {
         const { status, response } = await Tables.updateTableCell(params);
         if (status === 'success') {
            if (response.reload)// Needed for blob fields
               reloadTable();
            else
               queryTable.value.applyUpdate(payload);
         }
         else
            addNotification({ status: 'error', message: response });
      }
      catch (err) {
         addNotification({ status: 'error', message: err.stack });
      }

      isQuering.value = false;
   }

   /** The changed cells of the grid, saved together. After an error they stay in the grid, to be corrected */
   async function updateRows (params: TableRowsUpdateParams) {
      if (isBusy(params)) return;
      isQuering.value = true;

      let reload = false;
      try {
         const { status, response } = await Tables.updateTableRows(params);
         if (status === 'success') {
            queryTable.value.editsSaved();
            reload = response.reload;
         }
         else
            addNotification({ status: 'error', message: String(response) });
      }
      catch (err) {
         addNotification({ status: 'error', message: err.stack });
      }

      isQuering.value = false;
      if (reload) reloadTable();
   }

   /** Runs an action that reads the rows again: asks first when some changed cells are not saved */
   const guardEdits = (action: () => void) => {
      if (queryTable.value) queryTable.value.guardEdits(action);
      else action();
   };

   async function deleteSelected (payload: TableDeleteParams) {
      if (isBusy(payload)) return;
      isQuering.value = true;

      const params = {
         uid: uid,
         ...payload
      };

      try {
         const { status, response } = await Tables.deleteTableRows(params);
         isQuering.value = false;

         if (status === 'success')
            reloadTable();
         else
            addNotification({ status: 'error', message: response });
      }
      catch (err) {
         addNotification({ status: 'error', message: err.stack });
         isQuering.value = false;
      }
   }

   return {
      queryTable,
      isQuering,
      updateField,
      updateRows,
      guardEdits,
      deleteSelected
   };
}
