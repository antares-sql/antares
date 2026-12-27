<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="emit('close')"
         />
         <div ref="trapRef" class="modal-container p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="tasks"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('tasks.tasks') }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="emit('close')"
               />
            </div>
            <div class="modal-body">
               <p v-if="!tasks.length" class="tasks-empty my-2">
                  {{ t('tasks.noTasks') }}
               </p>
               <template v-for="group in groups" :key="group.id">
                  <h2 v-if="group.tasks.length" class="tasks-group-title">
                     {{ group.title }}
                  </h2>
                  <ul
                     v-if="group.tasks.length"
                     class="tasks-list"
                     :aria-label="group.title"
                  >
                     <li
                        v-for="task in group.tasks"
                        :key="task.id"
                        class="task-item"
                        :class="`task-${task.status}`"
                     >
                        <div class="task-main">
                           <div class="task-title">
                              <BaseIcon
                                 :icon-name="statusIcon(task)"
                                 class="task-status-icon mr-1"
                                 :size="18"
                                 :aria-hidden="true"
                              />
                              <span class="task-name">{{ taskLabel(task, t) }}</span>
                              <span class="task-connection">{{ connectionsOf(task) }}</span>
                           </div>
                           <div v-if="task.status === 'running'" class="task-progress">
                              <progress
                                 class="progress"
                                 max="100"
                                 :value="task.progress.percentage"
                                 :aria-label="taskLabel(task, t)"
                              />
                              <span class="task-detail">{{ progressText(task) }}</span>
                           </div>
                           <div v-else class="task-detail">
                              {{ outcomeText(task) }}
                           </div>
                           <div v-if="expanded.has(task.id)" class="task-errors">
                              <p v-if="task.error" class="text-error mb-1">
                                 {{ task.error }}
                              </p>
                              <pre v-if="task.errors.length">{{ formattedErrors(task) }}</pre>
                              <p
                                 v-for="warning in warningsOf(task)"
                                 :key="warning"
                                 class="mb-1"
                              >
                                 {{ warning }}
                              </p>
                           </div>
                        </div>
                        <div class="task-actions">
                           <button
                              v-if="hasDetails(task)"
                              class="btn btn-link btn-sm"
                              :aria-label="`${dialogOfTask(task.id) ? t('tasks.open') : t('tasks.details')}: ${taskLabel(task, t)}`"
                              :aria-expanded="dialogOfTask(task.id) ? undefined : expanded.has(task.id)"
                              @click="open(task)"
                           >
                              {{ dialogOfTask(task.id) ? t('tasks.open') : t('tasks.details') }}
                           </button>
                           <button
                              v-if="canShowInFolder(task)"
                              class="btn btn-link btn-sm"
                              :aria-label="`${t('tasks.showInFolder')}: ${taskLabel(task, t)}`"
                              @click="showInFolder(task)"
                           >
                              {{ t('tasks.showInFolder') }}
                           </button>
                           <button
                              v-if="task.status === 'running'"
                              class="btn btn-link btn-sm"
                              :aria-label="`${t('general.cancel')}: ${taskLabel(task, t)}`"
                              @click="askCancel(task)"
                           >
                              {{ t('general.cancel') }}
                           </button>
                        </div>
                     </li>
                  </ul>
               </template>
            </div>
            <div class="modal-footer">
               <button
                  v-if="finished.length"
                  class="btn btn-link mr-2"
                  @click="tasksStore.clearFinished()"
               >
                  {{ t('tasks.clearList') }}
               </button>
               <button class="btn btn-primary" @click="emit('close')">
                  {{ t('general.close') }}
               </button>
            </div>
         </div>
      </div>
      <ConfirmModal
         v-if="cancelAsked"
         :confirm-text="t('database.cancelExport')"
         :cancel-text="t('database.keepExporting')"
         @confirm="confirmCancel"
         @hide="cancelAsked = null"
      >
         <template #header>
            {{ t('database.cancelExport') }}
         </template>
         <template #body>
            {{ t('database.cancelExportRollback') }}
         </template>
      </ConfirmModal>
   </Teleport>
</template>

<script setup lang="ts">
import { TaskInfo } from 'common/interfaces/tasks';
import { formatDateTime } from 'common/libs/dates';
import { fileName } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Application from '@/ipc-api/Application';
import { cancelUndoesChanges, formatTaskDuration, taskLabel, warningText } from '@/libs/tasks';
import { useConnectionsStore } from '@/stores/connections';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();
const { localeString } = useFilters();
const { trapRef } = useFocusTrap();
const emit = defineEmits(['close']);

const tasksStore = useTasksStore();
const { tasks, running, finished } = storeToRefs(tasksStore);
const { dialogOfTask } = tasksStore;
const { getConnectionName } = useConnectionsStore();
const { getWorkspace } = useWorkspacesStore();

/** Tasks without a dialog whose details are shown here */
const expanded = reactive(new Set<string>());

/** The newest first */
const groups = computed(() => [
   { id: 'running', title: t('tasks.running'), tasks: [...running.value].reverse() },
   { id: 'finished', title: t('tasks.finished'), tasks: [...finished.value].sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0)) }
]);

const connectionName = (uid: string) => getConnectionName(uid) || uid;
/** With the destination of a copy: the arrow follows the direction of the text */
const connectionsOf = ({ uid, targetUid, targetFile, targetSchema }: TaskInfo) => {
   if (!targetUid) return connectionName(uid);
   const target = targetFile
      ? getConnectionName(targetUid) || fileName(targetFile)
      : `${connectionName(targetUid)}${getWorkspace(targetUid)?.customizations?.schemas === false ? '' : `, ${targetSchema}`}`;
   return `${connectionName(uid)} ${document.documentElement.dir === 'rtl' ? '←' : '→'} ${target}`;
};
const warningsOf = (task: TaskInfo) => (task.warnings ?? []).map(warning => warningText(warning, t));

const statusIcon = (task: TaskInfo) => {
   switch (task.status) {
      case 'running': return 'hourglass';
      case 'completed': return task.errors.length || task.warnings?.length ? 'alert-triangle' : 'circle-check';
      case 'cancelled': return 'circle-minus';
      case 'error': return 'circle-x';
   }
};

/** The percentage if known, otherwise what was processed: never a made-up percentage */
const progressText = (task: TaskInfo) => {
   const { percentage, rows, queryCount } = task.progress;
   const parts: string[] = [];
   if (typeof percentage === 'number') parts.push(`${percentage}%`);
   if (typeof rows === 'number') parts.push(t('tasks.rowsProcessed', { rows: localeString(rows) }));
   if (typeof queryCount === 'number') parts.push(t('tasks.queriesRun', { count: localeString(queryCount) }, queryCount));
   if (task.errors.length) parts.push(t('tasks.errorsCount', { count: task.errors.length }, task.errors.length));
   return parts.join(' · ');
};

const outcomeText = (task: TaskInfo) => {
   const status = { completed: t('tasks.completed'), cancelled: t('tasks.cancelled'), error: t('tasks.failed'), running: '' }[task.status];
   const parts = [status];
   if (task.errors.length) parts.push(t('tasks.errorsCount', { count: task.errors.length }, task.errors.length));
   if (task.warnings?.length) parts.push(t('tasks.warningsCount', { count: task.warnings.length }, task.warnings.length));
   if (task.endedAt) parts.push(t('tasks.duration', { duration: formatTaskDuration(task.startedAt, task.endedAt) }));
   return parts.join(' · ');
};

const formattedErrors = (task: TaskInfo) => task.errors
   .map(err => `${formatDateTime(err.time, 'HH:mm:ss')} ${err.message}`)
   .join('\n');

/** The dialog of the task is still there, or there is something to show here */
const hasDetails = (task: TaskInfo) => !!dialogOfTask(task.id) || !!task.error || task.errors.length > 0 || !!task.warnings?.length;

const open = (task: TaskInfo) => {
   if (tasksStore.restoreTaskDialog(task.id)) {
      emit('close');
      return;
   }
   if (expanded.has(task.id)) expanded.delete(task.id);
   else expanded.add(task.id);
};

const EXPORT_KINDS = ['export', 'parquet-export', 'export-rows'];
const canShowInFolder = (task: TaskInfo) =>
   task.status === 'completed' && !!task.file && EXPORT_KINDS.includes(task.kind) && fs.existsSync(task.file);

const showInFolder = (task: TaskInfo) => {
   Application.showItemInFolder(task.file);
};

/** Asked here, in the words of the tab, when stopping it undoes the changes of the tab not yet committed */
const cancelAsked = ref<TaskInfo | null>(null);

const askCancel = (task: TaskInfo) => {
   if (cancelUndoesChanges(task, getWorkspace(task.uid)?.customizations ?? {})) cancelAsked.value = task;
   else tasksStore.cancel(task.id, true);
};

const confirmCancel = () => {
   tasksStore.cancel(cancelAsked.value.id, false);
   cancelAsked.value = null;
};

const onKey = (e: KeyboardEvent) => {
   // The question answers its own Escape
   if (e.key !== 'Escape' || cancelAsked.value) return;
   e.stopPropagation();
   emit('close');
};
window.addEventListener('keydown', onKey);
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style lang="scss" scoped>
.modal-container {
  max-width: 640px;
}

.modal-body {
  max-height: 60vh;
  overflow-y: auto;
}

.tasks-group-title {
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  opacity: 0.7;
  margin: 0.4rem 0 0.2rem;
}

.tasks-list {
  list-style: none;
  margin: 0 0 0.6rem;
  padding: 0;
}

.task-item {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
  padding: 0.4rem 0;
  margin: 0;
  border-bottom: var(--border-width) solid var(--border-subtle);

  &:last-child {
    border-bottom: 0;
  }
}

.task-main {
  flex: 1;
  min-width: 0;
}

.task-title {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
}

.task-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tasks-empty {
  color: var(--text-muted);
}

.task-connection {
  color: var(--text-muted);
  font-size: 0.7rem;
  white-space: nowrap;
}

.task-progress {
  display: flex;
  align-items: center;
  gap: 0.5rem;

  .progress {
    flex: 1;
  }
}

.task-detail {
  font-size: 0.7rem;
  opacity: 0.85;
  white-space: nowrap;
}

.task-error .task-status-icon {
  color: var(--error);
}

.task-errors pre {
  max-height: 10rem;
  overflow: auto;
  font-size: 0.7rem;
  white-space: pre-wrap;
  margin: 0.2rem 0 0;
}

.task-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}
</style>
