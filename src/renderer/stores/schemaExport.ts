import { defineStore } from 'pinia';

import { useTasksStore } from './tasks';
import { useWorkspacesStore } from './workspaces';

/** Opens the dump dialog on the selected connection: one of the task dialogs, several can be open */
export const useSchemaExportStore = defineStore('schemaExport', {
   actions: {
      showExportModal (schema?: string, table?: string) {
         const uid = useWorkspacesStore().getSelected;
         if (!uid || !schema) return;
         useTasksStore().openDialog({ type: 'export', uid, schema, table });
      }
   }
});
