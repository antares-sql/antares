import { onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';

import { taskLabel } from '@/libs/tasks';
import { useNotificationsStore } from '@/stores/notifications';
import { onTaskEnded, useTasksStore } from '@/stores/tasks';

/**
 * A notification when a task ends while its dialog is minimized: an open dialog shows the end by itself.
 * With errors, its button opens the dialog again on the details.
 */
export function useTaskNotifications () {
   const { t } = useI18n();
   const tasksStore = useTasksStore();
   const { addNotification } = useNotificationsStore();

   const stop = onTaskEnded(task => {
      const dialog = tasksStore.dialogOfTask(task.id);
      if (!dialog?.minimized || task.status === 'cancelled') return;

      const name = taskLabel(task, t);
      const failed = task.status === 'error';
      const withErrors = !failed && task.errors.length > 0;
      const withWarnings = !failed && !!task.warnings?.length;
      // The window offers to save the new database as a connection
      const isNewDatabase = !failed && !!task.targetFile;
      const details = { label: t('tasks.details'), run: () => tasksStore.restoreTaskDialog(task.id) };

      addNotification({
         status: failed ? 'error' : withErrors || withWarnings ? 'warning' : 'success',
         message: failed
            ? `${t('tasks.taskFailed', { task: name })}${task.error ? `: ${task.error}` : ''}`
            : withErrors ? t('tasks.taskCompletedWithErrors', { task: name }) : t(withWarnings ? 'tasks.taskCompletedWithWarnings' : 'tasks.taskCompleted', { task: name }),
         action: failed || withErrors || withWarnings ? details : isNewDatabase ? { ...details, label: t('tasks.open') } : undefined
      });
   });

   onBeforeUnmount(stop);
}
