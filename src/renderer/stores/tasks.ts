import { TaskInfo } from 'common/interfaces/tasks';
import { defineStore } from 'pinia';

import Tasks from '@/ipc-api/Tasks';

/**
 * Background tasks (exports, imports): a mirror of the registry of the main process, kept up to date by its
 * `task-update` events. Dialogs, the side bar and the explorer read the state from here, never keep their own.
 */
export const useTasksStore = defineStore('tasks', {
   state: () => ({
      tasks: [] as TaskInfo[],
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
         if (index >= 0) this.tasks[index] = task;
         else this.tasks.push(task);
      },
      /** `confirm`: asks the user first. Resolves to whether the task is being cancelled */
      async cancel (id: string, confirm = false) {
         const { status, response } = await Tasks.cancel({ id, confirm });
         return status === 'success' && response.willAbort;
      },
      async clearFinished () {
         await Tasks.clearFinished();
      }
   }
});
