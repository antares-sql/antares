import { ParquetExportParams, RowsExportParams } from 'common/interfaces/dataFiles';
import { ExportFormat } from 'common/libs/exportRows';
import { fileName } from 'common/libs/fileDatabases';
import { uidGen } from 'common/libs/uidGen';
import { ref } from 'vue';

import { useFilters } from '@/composables/useFilters';
import { i18n } from '@/i18n';
import Application from '@/ipc-api/Application';
import Tables from '@/ipc-api/Tables';
import { useNotificationsStore } from '@/stores/notifications';
import { useTasksStore } from '@/stores/tasks';

export type RowsExportFormat = ExportFormat | 'parquet';

/** The format: what the main process needs besides the rows (name of the table, CSV and SQL options) */
export type RowsExportOptions = Pick<RowsExportParams, 'table' | 'csvOptions' | 'sqlOptions' | 'omitColumns'>;

const FILTERS: Record<RowsExportFormat, string> = {
   csv: 'CSV',
   json: 'JSON',
   sql: 'SQL',
   php: 'PHP',
   md: 'Markdown',
   parquet: 'Parquet'
};

/**
 * Exports all the rows of a table or of a query to a file, not only the ones in the grid: read and written in blocks
 * by the main process (Parquet by the engine when it can), as a background task
 */
export function useRowsExport (uid: string) {
   const { t } = i18n.global;
   const { localeString } = useFilters();
   const { addNotification } = useNotificationsStore();
   const tasksStore = useTasksStore();

   /** The export is taking long enough to offer to cancel it */
   const isExporting = ref(false);
   let isBusy = false;
   /** The export is a background task, also listed and cancelled in the tasks dialog */
   let taskId = '';
   let isCancelled = false;

   /** `options` for the formats other than Parquet */
   const exportAll = async (name: string, format: RowsExportFormat, params: Omit<ParquetExportParams, 'file' | 'overwrite'>, options?: RowsExportOptions) => {
      if (isBusy) return;

      const { canceled, filePath } = await Application.showSaveDialog({
         defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '_')}.${format}`,
         filters: [{ name: FILTERS[format], extensions: [format] }],
         properties: ['showOverwriteConfirmation']
      });
      if (canceled || !filePath) return;

      // The dialog asked about the file with the name typed: not about the one with the extension added here
      const hasExtension = new RegExp(`\\.${format}$`, 'i').test(filePath);
      const file = hasExtension ? filePath : `${filePath}.${format}`;

      isBusy = true;
      isCancelled = false;
      taskId = uidGen('T');
      const showCancel = setTimeout(() => {
         isExporting.value = true;
      }, 400);

      const request = { ...params, uid, file, overwrite: hasExtension, taskId };
      const { status, response } = format === 'parquet'
         ? await Tables.exportParquet(request)
         : await Tables.exportRows({ ...request, format, table: name, ...options });
      // Also cancelled from the tasks dialog
      if (tasksStore.getTask(taskId)?.status === 'cancelled') isCancelled = true;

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
      tasksStore.cancel(taskId);
   };

   return { isExporting, exportAll, cancelExport };
}
