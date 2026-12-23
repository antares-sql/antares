import { fileName, isDataFile } from 'common/libs/fileDatabases';
import { webUtils } from 'electron';
import { computed, ref } from 'vue';

import { i18n } from '@/i18n';
import Application from '@/ipc-api/Application';
import Tables from '@/ipc-api/Tables';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

/** Files the code editors take as text when dropped on them */
const isTextScript = (name: string) => /\.(sql|txt)$/i.test(name);

/** Data files (Parquet, CSV, JSON...) queried in place: chosen from a dialog or dropped on the workspace, one query tab each */
export function useDataFiles (uid: string) {
   const { t } = i18n.global;
   const { getWorkspace, newTab } = useWorkspacesStore();
   const { addNotification } = useNotificationsStore();

   const workspace = computed(() => getWorkspace(uid));
   const canOpenDataFiles = computed(() => workspace.value?.connectionStatus === 'connected' && !!workspace.value.customizations.dataFiles);
   const isDraggingFiles = ref(false);

   const openFiles = async (paths: string[]) => {
      const { customizations } = workspace.value;
      const supported = paths.filter(path => isDataFile(customizations, path));

      for (const file of supported) {
         const { status, response } = await Tables.getDataFileQuery({ uid, file });
         if (!canOpenDataFiles.value) return; // Disconnected in the meantime
         if (status === 'error') {
            addNotification({ status: 'error', message: String(response) });
            continue;
         }

         newTab({
            uid,
            type: 'query',
            schema: workspace.value.breadcrumbs.schema,
            elementName: fileName(file),
            content: response,
            autorun: true
         });
      }

      if (supported.length < paths.length) {
         const formats = customizations.dataFiles.filter(extension => !extension.includes('.')).map(extension => extension.toUpperCase());
         const files = paths.filter(path => !supported.includes(path)).map(fileName);
         addNotification({ status: 'error', message: t('database.unsupportedDataFile', { files: files.join(', '), formats: formats.join(', ') }) });
      }
   };

   /** Files chosen by the user, none if they cancel */
   const chooseDataFiles = async (title: string, multiple = false): Promise<string[]> => {
      if (!canOpenDataFiles.value) return [];
      const { canceled, filePaths } = await Application.showOpenDialog({
         title,
         properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
         // The dialogs of the systems match the last extension only (.csv.gz)
         filters: [{
            name: t('database.dataFiles'),
            extensions: [...new Set(workspace.value.customizations.dataFiles.map(extension => extension.split('.').pop()))]
         }]
      });
      return canceled ? [] : filePaths;
   };

   /** File for a new table: a data file DuckDB queries, or one whose rows any engine imports */
   const chooseTableFile = async (title: string): Promise<string> => {
      if (canOpenDataFiles.value) return (await chooseDataFiles(title))[0];
      const types = workspace.value?.customizations.dataImport;
      if (workspace.value?.connectionStatus !== 'connected' || !types?.length) return undefined;
      const { canceled, filePaths } = await Application.showOpenDialog({
         title,
         properties: ['openFile'],
         filters: [{ name: t('database.dataFiles'), extensions: [...new Set(types.map(extension => extension.split('.').pop()))] }]
      });
      return canceled ? undefined : filePaths[0];
   };

   const openDataFile = async () => {
      const files = await chooseDataFiles(t('database.openDataFile'), true);
      if (files.length) openFiles(files);
   };

   const isFileDrag = (event: DragEvent) => canOpenDataFiles.value && event.dataTransfer.types.includes('Files');

   const onFilesDragover = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      isDraggingFiles.value = true;
   };

   /** The pointer left the workspace, not one of its elements */
   const onFilesDragleave = (event: DragEvent) => {
      if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node))
         isDraggingFiles.value = false;
   };

   const onFilesDrop = (event: DragEvent) => {
      isDraggingFiles.value = false;
      if (!isFileDrag(event)) return;

      const files = [...event.dataTransfer.files];
      if (files.every(file => isTextScript(file.name)) && (event.target as HTMLElement).closest?.('.cm-editor')) return;

      event.preventDefault();
      event.stopPropagation(); // The code editor would insert the content of the file
      openFiles(files.map(file => webUtils.getPathForFile(file)));
   };

   return { isDraggingFiles, chooseDataFiles, chooseTableFile, openDataFile, onFilesDragover, onFilesDragleave, onFilesDrop };
}
