import { TaskInfo } from 'common/interfaces/tasks';
import { uidGen } from 'common/libs/uidGen';
import { defineStore } from 'pinia';

import Tasks from '@/ipc-api/Tasks';

/** A dialog of a task (export, SQL import): several can be open, minimized ones stay mounted to be opened again */
export interface TaskDialog {
   key: string;
   type: 'export' | 'import-sql';
   /** Connection, fixed at the opening: the selected workspace may change while it's minimized */
   uid: string;
   schema: string;
   table?: string;
   file?: string;
   /** Set once the task starts */
   taskId?: string;
   minimized: boolean;
}

type EndListener = (task: TaskInfo) => void;
const endListeners: EndListener[] = [];

/** Called once when a task stops running (completed, cancelled or failed) */
export function onTaskEnded (listener: EndListener) {
   endListeners.push(listener);
   return () => {
      const index = endListeners.indexOf(listener);
      if (index >= 0) endListeners.splice(index, 1);
   };
}

/**
 * Background tasks (exports, imports): a mirror of the registry of the main process, kept up to date by its
 * `task-update` events. Dialogs, the side bar and the explorer read the state from here, never keep their own.
 */
export const useTasksStore = defineStore('tasks', {
   state: () => ({
      tasks: [] as TaskInfo[],
      dialogs: [] as TaskDialog[],
      isTasksModal: false,
      listening: false
   }),
   getters: {
      getTask: state => (id: string) => state.tasks.find(task => task.id === id),
      running: state => state.tasks.filter(task => task.status === 'running'),
      finished: state => state.tasks.filter(task => task.status !== 'running'),
      /** Average of the known percentages of the running tasks, null if none is known */
      overallProgress (): number | null {
         const known = (this.running as TaskInfo[])
            .map(task => task.progress.percentage)
            .filter((p): p is number => typeof p === 'number');
         return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
      },
      dialogOfTask: state => (taskId: string) => state.dialogs.find(dialog => dialog.taskId === taskId),
      isMinimized: state => (key: string) => !!state.dialogs.find(dialog => dialog.key === key)?.minimized,
      hasVisibleDialog: state => state.dialogs.some(dialog => !dialog.minimized)
   },
   actions: {
      /** Starts listening to the main process: once, also if called again */
      async init () {
         if (this.listening) return;
         this.listening = true;

         const updated = new Set<string>();
         Tasks.onUpdate(task => {
            updated.add(task.id);
            this.upsert(task);
         });
         Tasks.onRemoved(id => {
            this.tasks = this.tasks.filter((task: TaskInfo) => task.id !== id);
         });

         const { status, response } = await Tasks.list();
         if (status !== 'success') return;
         // Events received while the list was on its way are newer
         for (const task of response)
            if (!updated.has(task.id)) this.upsert(task);
      },
      upsert (task: TaskInfo) {
         const index = this.tasks.findIndex((t: TaskInfo) => t.id === task.id);
         const wasRunning = index >= 0 && this.tasks[index].status === 'running';
         if (index >= 0) this.tasks[index] = task;
         else this.tasks.push(task);

         if (wasRunning && task.status !== 'running')
            for (const listener of [...endListeners]) listener(task);
      },
      /** `confirm`: asks the user first. Resolves to whether the task is being cancelled */
      async cancel (id: string, confirm = false) {
         const { status, response } = await Tasks.cancel({ id, confirm });
         return status === 'success' && response.willAbort;
      },
      /** Also closes the minimized dialogs of the ended tasks: nothing would open them anymore */
      async clearFinished () {
         this.dialogs = this.dialogs.filter((d: TaskDialog) =>
            !d.minimized || !d.taskId || this.getTask(d.taskId)?.status === 'running');
         await Tasks.clearFinished();
      },
      openDialog (dialog: Omit<TaskDialog, 'key' | 'minimized' | 'taskId'>) {
         const key = uidGen('D');
         this.dialogs.push({ ...dialog, key, minimized: false });
         return key;
      },
      setDialogTask (key: string, taskId: string) {
         const dialog = this.dialogs.find((d: TaskDialog) => d.key === key);
         if (dialog) dialog.taskId = taskId;
      },
      closeDialog (key: string) {
         this.dialogs = this.dialogs.filter((d: TaskDialog) => d.key !== key);
      },
      minimizeDialog (key: string) {
         const dialog = this.dialogs.find((d: TaskDialog) => d.key === key);
         if (dialog) dialog.minimized = true;
      },
      /** Opens again the dialog of a task. False if it has none (closed after the end) */
      restoreTaskDialog (taskId: string) {
         const dialog = this.dialogs.find((d: TaskDialog) => d.taskId === taskId);
         if (!dialog) return false;
         dialog.minimized = false;
         return true;
      },
      showTasksModal () {
         this.isTasksModal = true;
      },
      hideTasksModal () {
         this.isTasksModal = false;
      }
   }
});
