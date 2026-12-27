import { NewTask, TaskError, TaskInfo, TaskProgress, TaskStatus, TaskWarning } from 'common/interfaces/tasks';
import { isWritingInto } from 'common/libs/taskConnections';
import { randomUUID } from 'crypto';

export interface TaskControls {
   /** Asks the task to stop: it ends later with `finish(id, 'cancelled')` */
   cancel: () => unknown;
}

type ChangeListener = (task: TaskInfo) => void;
type RemoveListener = (id: string) => void;

const copy = (task: TaskInfo): TaskInfo => ({
   ...task,
   tables: task.tables ? [...task.tables] : undefined,
   progress: { ...task.progress },
   errors: task.errors.map(e => ({ ...e })),
   warnings: task.warnings?.map(w => ({ ...w })),
   busy: task.busy.map(b => ({ ...b }))
});

/**
 * Every background task of the app (exports, imports), each with its own id. The only place their state lives:
 * the renderer mirrors it through `onChange`, and the main process asks it which elements are in use.
 * The state is never saved: a task that ends, fails or is cancelled stops using its elements by itself.
 */
export class TaskRegistry {
   private readonly _tasks = new Map<string, TaskInfo>();
   private readonly _controls = new Map<string, TaskControls>();
   /** Tasks not started yet, and whether the user already stopped them */
   private readonly _preparing = new Map<string, { isCancelled: boolean }>();
   private readonly _changeListeners: ChangeListener[] = [];
   private readonly _removeListeners: RemoveListener[] = [];

   onChange (listener: ChangeListener) {
      this._changeListeners.push(listener);
   }

   onRemove (listener: RemoveListener) {
      this._removeListeners.push(listener);
   }

   /**
    * For a task with long checks before its start: until then `cancel` finds it here. Who prepares it reads
    * `isCancelled` right before starting it, and calls `prepared` in any case at the end.
    */
   prepare (id: string): { readonly isCancelled: boolean } {
      const state = { isCancelled: false };
      this._preparing.set(id, state);
      return state;
   }

   prepared (id: string) {
      this._preparing.delete(id);
   }

   start (info: NewTask, controls: TaskControls): TaskInfo {
      const id = info.id ?? randomUUID();
      if (this._tasks.has(id)) throw new Error(`Task ${id} already exists`);

      const task: TaskInfo = {
         id,
         kind: info.kind,
         uid: info.uid,
         schema: info.schema,
         targetUid: info.targetUid,
         targetFile: info.targetFile,
         targetSchema: info.targetSchema,
         tables: info.tables,
         file: info.file,
         tabTransaction: info.tabTransaction,
         busy: info.busy ?? [],
         status: 'running',
         progress: {},
         errors: [],
         startedAt: Date.now()
      };
      this._preparing.delete(id);
      this._tasks.set(id, task);
      this._controls.set(id, controls);
      this._emit(task);
      return copy(task);
   }

   get (id: string): TaskInfo | undefined {
      const task = this._tasks.get(id);
      return task ? copy(task) : undefined;
   }

   list (): TaskInfo[] {
      return [...this._tasks.values()].map(copy);
   }

   running (): TaskInfo[] {
      return this.list().filter(task => task.status === 'running');
   }

   /** The import running on a connection, or the copy writing in it: only one at a time per connection */
   runningImport (uid: string): TaskInfo | undefined {
      return this.running().find(task => isWritingInto(task, uid));
   }

   progress (id: string, progress: TaskProgress) {
      const task = this._running(id);
      if (!task) return;
      task.progress = { ...task.progress, ...progress };
      this._emit(task);
   }

   addError (id: string, error: TaskError) {
      const task = this._running(id);
      if (!task) return;
      task.errors.push({ ...error });
      this._emit(task);
   }

   addWarning (id: string, warning: TaskWarning) {
      const task = this._running(id);
      if (!task) return;
      (task.warnings ??= []).push({ ...warning });
      this._emit(task);
   }

   finish (id: string, status: Exclude<TaskStatus, 'running'>, error?: string) {
      const task = this._running(id);
      if (!task) return;
      task.status = status;
      task.endedAt = Date.now();
      if (error !== undefined) task.error = error;
      this._controls.delete(id);
      this._emit(task);
   }

   /** False if the task isn't running anymore */
   cancel (id: string): boolean {
      const preparing = this._preparing.get(id);
      if (preparing) {
         preparing.isCancelled = true;
         return true;
      }
      const controls = this._running(id) && this._controls.get(id);
      if (!controls) return false;
      controls.cancel();
      return true;
   }

   /** Removes the tasks that ended ("Clear list") */
   clearFinished () {
      for (const [id, task] of this._tasks) {
         if (task.status === 'running') continue;
         this._tasks.delete(id);
         for (const listener of this._removeListeners) listener(id);
      }
   }

   private _running (id: string) {
      const task = this._tasks.get(id);
      return task?.status === 'running' ? task : undefined;
   }

   private _emit (task: TaskInfo) {
      for (const listener of this._changeListeners) listener(copy(task));
   }
}

/** The registry of the app */
export const taskRegistry = new TaskRegistry();
