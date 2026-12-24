import { computed, Ref, ref } from 'vue';

import { useTasksStore } from '@/stores/tasks';

/**
 * Closing and minimizing the dialog of a background task (export, SQL import).
 * - before the start and after the end, closing just closes;
 * - while it runs, closing (X, Esc) asks: stop it, minimize the dialog or go back. A click outside does nothing;
 * - minimized, the dialog stays mounted but hidden: the tasks list opens it again with everything it collected.
 *
 * `busy`: the dialog started the task and is waiting for its end.
 */
export function useTaskDialog (dialogKey: Ref<string>, taskId: Ref<string>, busy: Ref<boolean>, close: () => void) {
   const tasksStore = useTasksStore();

   const task = computed(() => taskId.value ? tasksStore.getTask(taskId.value) : undefined);
   const isRunning = computed(() => busy.value);
   const minimized = computed(() => tasksStore.isMinimized(dialogKey.value));
   const isCloseConfirm = ref(false);

   const minimize = () => {
      isCloseConfirm.value = false;
      tasksStore.minimizeDialog(dialogKey.value);
   };

   const requestClose = () => {
      if (isRunning.value) isCloseConfirm.value = true;
      else close();
   };

   /** A click outside the dialog: it would lose a running task by mistake */
   const onOverlayClick = () => {
      if (!isRunning.value) close();
   };

   const stopTask = async () => {
      isCloseConfirm.value = false;
      if (await tasksStore.cancel(taskId.value)) close();
   };

   return { task, isRunning, minimized, minimize, requestClose, onOverlayClick, stopTask, isCloseConfirm };
}
