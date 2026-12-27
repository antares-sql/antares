import { blockingTask, BusyAction, BusyTarget } from 'common/libs/busyElements';
import { isWritingInto } from 'common/libs/taskConnections';

import { i18n } from '@/i18n';
import { taskLabel } from '@/libs/tasks';
import { useTasksStore } from '@/stores/tasks';

/**
 * The one check of the elements in use by a background task, for every place that offers an action on a table or
 * a schema (explorer menus, tab toolbars, the grid, dialogs, shortcuts, command palette). Unavailable actions are
 * shown disabled with the reason, never hidden. The main process checks again (`busyGuard.ts`).
 */
export function useBusyElements () {
   // Global translations: also used outside of components (composables of the result tables)
   const { t } = i18n.global;
   const tasksStore = useTasksStore();

   /** Why the action isn't available, null if it is */
   const busyReason = (target: BusyTarget, action: BusyAction): string | null => {
      const task = blockingTask(tasksStore.tasks, target, action);
      return task ? t('tasks.inUseBy', { task: taskLabel(task, t) }) : null;
   };

   const isBusy = (target: BusyTarget, action: BusyAction) => !!blockingTask(tasksStore.tasks, target, action);

   /**
    * The running task using the element in any way, for the indicator in the explorer: a table is in use when a task
    * uses it or its whole schema, a schema when a task uses it or one of its tables
    */
   const taskUsing = (target: BusyTarget) => tasksStore.running.find(task => task.busy.some(element =>
      element.uid === target.uid &&
      element.schema === target.schema &&
      (target.table === undefined || element.table === undefined || element.table === target.table)
   ));

   /** One import, or copy into it, at a time per connection: why another one can't start, null if it can */
   const importReason = (uid: string): string | null => {
      const running = tasksStore.running.find(task => isWritingInto(task, uid));
      return running ? t('tasks.inUseBy', { task: taskLabel(running, t) }) : null;
   };

   return { busyReason, isBusy, taskUsing, importReason };
}
