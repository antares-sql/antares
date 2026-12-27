import { TaskInfo } from 'common/interfaces/tasks';
import { usesConnection } from 'common/libs/taskConnections';
import { uidGen } from 'common/libs/uidGen';
import { defineStore } from 'pinia';

import Tasks from '@/ipc-api/Tasks';

/** An export is always of a schema, an import asks for its destination: `schema` is only the proposed one */
type TaskDialogTarget =
   | { type: 'export'; schema: string; table?: string }
   | { type: 'import-sql'; schema?: string; file: string };

/** Connection, fixed at the opening: the selected workspace may change while the dialog is minimized */
type NewTaskDialog = TaskDialogTarget & { uid: string };

/** A dialog of a task (export, SQL import): several can be open, minimized ones stay mounted to be opened again */
export type TaskDialog = NewTaskDialog & {
   key: string;
   /** Set once the task starts */
   taskId?: string;
   minimized: boolean;
};

/** What runs once the user agreed to stop the tasks (the disconnection) */
let afterStop: (() => void) | null = null;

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
      listening: false,
      /** Asking to stop the running tasks first: of a connection, or all of them (`uid: null`, closing the app) */
      stopConfirm: null as { uid: string | null } | null,
      /** A file to import into a table, chosen in the explorer: the tab of the table opens "Insert rows" with it */
      pendingFileImport: null as { uid: string; schema: string; table: string; file: string } | null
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
      hasVisibleDialog: state => state.dialogs.some(dialog => !dialog.minimized),
      /** The running tasks the confirmation would stop */
      tasksToStop (): TaskInfo[] {
         if (!this.stopConfirm) return [];
         const uid = this.stopConfirm.uid;
         return (this.running as TaskInfo[]).filter(task => uid === null || usesConnection(task, uid));
      }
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
      openDialog (dialog: NewTaskDialog) {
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
      /** Disconnecting would stop the tasks of the connection without warning: asks first, if there are any */
      confirmDisconnect (uid: string, disconnect: () => void) {
         if (!(this.running as TaskInfo[]).some(task => usesConnection(task, uid))) {
            disconnect();
            return;
         }
         afterStop = disconnect;
         this.stopConfirm = { uid };
      },
      /** Asked by the main process: the window is closing while tasks run */
      confirmClose () {
         afterStop = null;
         this.stopConfirm = { uid: null };
      },
      async stopTasksAndGo () {
         const request = this.stopConfirm;
         if (!request) return;
         const then = afterStop;
         this.dismissStopConfirm();

         // Main stops them all and closes the window
         if (request.uid === null) {
            Tasks.closeAnyway();
            return;
         }
         const toStop = (this.running as TaskInfo[]).filter(task => usesConnection(task, request.uid));
         await Promise.all(toStop.map(task => this.cancel(task.id, false)));
         then?.();
      },
      dismissStopConfirm () {
         this.stopConfirm = null;
         afterStop = null;
      },
      requestFileImport (request: { uid: string; schema: string; table: string; file: string }) {
         this.pendingFileImport = request;
      },
      /** The file to import into this table, once */
      takeFileImport (uid: string, schema: string, table: string): string | null {
         const request = this.pendingFileImport;
         if (!request || request.uid !== uid || request.schema !== schema || request.table !== table) return null;
         this.pendingFileImport = null;
         return request.file;
      },
      showTasksModal () {
         this.isTasksModal = true;
      },
      hideTasksModal () {
         this.isTasksModal = false;
      }
   }
});
