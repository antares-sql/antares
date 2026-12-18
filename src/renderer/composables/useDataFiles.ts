import { buildDataFileQuery, isDataFile } from 'common/libs/fileDatabases';
import { webUtils } from 'electron';
import { computed, ref } from 'vue';

import { i18n } from '@/i18n';
import Application from '@/ipc-api/Application';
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

   const openFiles = (paths: string[]) => {
      const { customizations, breadcrumbs } = workspace.value;
      const supported = paths.filter(path => isDataFile(customizations, path));

      for (const path of supported) {
         newTab({
            uid,
            type: 'query',
            schema: breadcrumbs.schema,
            elementName: path.split(/[\\/]/).pop(),
            content: buildDataFileQuery(customizations, path),
            autorun: true
         });
      }

      if (supported.length < paths.length) {
         const formats = customizations.dataFiles.filter(extension => !extension.includes('.')).map(extension => extension.toUpperCase());
         const files = paths.filter(path => !supported.includes(path)).map(path => path.split(/[\\/]/).pop());
         addNotification({ status: 'error', message: t('database.unsupportedDataFile', { files: files.join(', '), formats: formats.join(', ') }) });
      }
   };

   const openDataFile = async () => {
      if (!canOpenDataFiles.value) return;
      const { canceled, filePaths } = await Application.showOpenDialog({
         title: t('database.openDataFile'),
         properties: ['openFile', 'multiSelections'],
         // The dialogs of the systems match the last extension only (.csv.gz)
         filters: [{
            name: t('database.dataFiles'),
            extensions: [...new Set(workspace.value.customizations.dataFiles.map(extension => extension.split('.').pop()))]
         }]
      });
      if (!canceled) openFiles(filePaths);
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

   return { canOpenDataFiles, isDraggingFiles, openDataFile, onFilesDragover, onFilesDragleave, onFilesDrop };
}
