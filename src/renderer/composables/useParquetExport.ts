import { ParquetExportParams } from 'common/interfaces/dataFiles';
import { fileName } from 'common/libs/fileDatabases';
import { ref } from 'vue';

import { useFilters } from '@/composables/useFilters';
import { i18n } from '@/i18n';
import Application from '@/ipc-api/Application';
import Schema from '@/ipc-api/Schema';
import Tables from '@/ipc-api/Tables';
import { useNotificationsStore } from '@/stores/notifications';

/** Exports all the rows of a table or of a query to a Parquet file written by the engine, not only the ones in the grid */
export function useParquetExport (uid: string) {
   const { t } = i18n.global;
   const { localeString } = useFilters();
   const { addNotification } = useNotificationsStore();

   /** The export is taking long enough to offer to cancel it */
   const isExporting = ref(false);
   let isBusy = false;
   let exportTab = '';
   let isCancelled = false;

   const exportParquet = async (name: string, params: Omit<ParquetExportParams, 'file' | 'overwrite'>) => {
      if (isBusy) return;

      const { canceled, filePath } = await Application.showSaveDialog({
         defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '_')}.parquet`,
         filters: [{ name: 'Parquet', extensions: ['parquet'] }],
         properties: ['showOverwriteConfirmation']
      });
      if (canceled || !filePath) return;

      // The dialog asked about the file with the name typed: not about the one with the extension added here
      const hasExtension = /\.parquet$/i.test(filePath);
      const file = hasExtension ? filePath : `${filePath}.parquet`;

      isBusy = true;
      isCancelled = false;
      exportTab = params.tabUid;
      const showCancel = setTimeout(() => {
         isExporting.value = true;
      }, 400);

      const { status, response } = await Tables.exportParquet({ ...params, uid, file, overwrite: hasExtension });

      clearTimeout(showCancel);
      isExporting.value = false;
      isBusy = false;
      if (status === 'success')
         addNotification({ status: 'success', message: t('database.rowsExported', { rows: localeString(response), file: fileName(file) }, response) });
      else if (!isCancelled)
         addNotification({ status: 'error', message: String(response) });

      return { cancelled: isCancelled && status !== 'success' };
   };

   /** The file is not written, one that was there stays as it was */
   const cancelExport = () => {
      isCancelled = true;
      Schema.killTabQuery({ uid, tabUid: exportTab });
   };

   return { isExporting, exportParquet, cancelExport };
}
