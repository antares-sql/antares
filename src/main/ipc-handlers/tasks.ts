import { TaskKind } from 'common/interfaces/tasks';
import { dialog, ipcMain } from 'electron';

import { TaskRegistry, taskRegistry } from '../libs/tasks/TaskRegistry';
import { createHandle, IpcMainLike } from './handle';

const CONFIRM_MESSAGES: Partial<Record<TaskKind, string>> = {
   export: 'Are you sure you want to abort the export',
   'parquet-export': 'Are you sure you want to abort the export',
   'export-rows': 'Are you sure you want to abort the export',
   'import-sql': 'Are you sure you want to abort the import',
   'import-file': 'Are you sure you want to abort the import'
};

/** Background tasks: their list and cancellation. Their changes reach the renderer as `task-update` events */
export default (ipc: IpcMainLike = ipcMain, tasks: TaskRegistry = taskRegistry) => {
   const handle = createHandle(ipc);

   handle('get-tasks', () => tasks.list());

   /** `confirm`: asks the user first with a native dialog */
   handle('cancel-task', async ({ id, confirm }: { id: string; confirm?: boolean }) => {
      const task = tasks.get(id);
      // No task yet: it may still be preparing its data, `tasks.cancel()` knows
      if (task && task.status !== 'running') return { willAbort: false };

      if (confirm && task) {
         const result = await dialog.showMessageBox({
            type: 'warning',
            message: CONFIRM_MESSAGES[task.kind] ?? 'Are you sure you want to abort the operation',
            buttons: ['Cancel', 'Abort'],
            defaultId: 0,
            cancelId: 0
         });
         if (result.response !== 1) return { willAbort: false };
      }

      return { willAbort: tasks.cancel(id) };
   });

   handle('clear-tasks', () => {
      tasks.clearFinished();
   });
};
