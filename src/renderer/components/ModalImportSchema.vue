<template>
   <Teleport to="#window-content">
      <Transition name="task-minimize" @before-leave="aimAtTasksIcon">
         <div v-if="!minimized" class="modal active">
            <a
               class="modal-overlay"
               aria-hidden="true"
               @click.stop="onOverlayClick"
            />
            <div ref="trapRef" class="modal-container p-0">
               <div class="modal-header pl-2">
                  <div class="modal-title h6">
                     <div class="d-flex">
                        <BaseIcon
                           icon-name="database+down"
                           class="mr-1"
                           :size="24"
                        />
                        <span class="cut-text">{{ t('database.importSchema') }}</span>
                     </div>
                  </div>
                  <a
                     v-if="isImporting"
                     v-button="t('tasks.minimize')"
                     class="btn btn-clear c-hand task-minimize-btn"
                     @click.stop="minimize"
                  >
                     <BaseIcon icon-name="window-minimize" :size="16" />
                  </a>
                  <a
                     v-button="t('general.close')"
                     class="btn btn-clear c-hand"
                     @click.stop="requestClose"
                  />
               </div>
               <div class="modal-body pb-0">
                  {{ file }}
                  <div v-if="queryErrors.length > 0" class="mt-2">
                     <label>{{ t('database.importQueryErrors', queryErrors.length) }}</label>
                     <textarea
                        :value="formattedQueryErrors"
                        class="form-input"
                        rows="5"
                        readonly
                     />
                  </div>
               </div>
               <div class="modal-footer columns">
                  <div class="column col modal-progress-wrapper text-left">
                     <div class="import-progress">
                        <span class="progress-status">
                           {{ progressPercentage }}% - {{ progressStatus }} - {{ t('database.executedQueries', queryCount) }}
                        </span>
                        <progress
                           class="progress d-block"
                           :value="progressPercentage"
                           max="100"
                        />
                     </div>
                  </div>
                  <div class="column col-auto px-0">
                     <button class="btn btn-link" @click.stop="requestClose">
                        {{ completed ? t('general.close') : t('general.cancel') }}
                     </button>
                  </div>
               </div>
            </div>
         </div>
      </Transition>
      <ModalTaskCloseConfirm
         v-if="isCloseConfirm"
         :task-name="taskName"
         @stop="stopTask"
         @minimize="minimize"
         @back="isCloseConfirm = false"
      />
   </Teleport>
</template>

<script setup lang="ts">
import { formatDateTime } from 'common/libs/dates';
import { uidGen } from 'common/libs/uidGen';
import { computed, onBeforeUnmount, onMounted, ref, toRef } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import ModalTaskCloseConfirm from '@/components/ModalTaskCloseConfirm.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { useTaskDialog } from '@/composables/useTaskDialog';
import Schema from '@/ipc-api/Schema';
import { aimAtTasksIcon, taskLabel } from '@/libs/tasks';
import { useConsoleStore } from '@/stores/console';
import { useNotificationsStore } from '@/stores/notifications';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();
// No autofocus: these dialogs had none before getting the focus trap
const { trapRef } = useFocusTrap({ disableAutofocus: true });

const { addNotification } = useNotificationsStore();
const tasksStore = useTasksStore();
const { getWorkspace, refreshSchema } = useWorkspacesStore();

/** One dialog of the tasks store: it starts the import of `file` as soon as it opens */
const props = defineProps({
   dialogKey: { type: String, required: true },
   uid: { type: String, required: true },
   schema: { type: String, required: true },
   file: { type: String, required: true }
});

const isImporting = ref(false);
const completed = ref(false);
const progressStatus = ref('Reading');
/** The import is a background task: its progress and errors are in the tasks store */
const taskId = ref('');

const close = () => tasksStore.closeDialog(props.dialogKey);
const { task, minimized, minimize, requestClose, onOverlayClick, stopTask, isCloseConfirm } =
   useTaskDialog(toRef(props, 'dialogKey'), taskId, isImporting, close);

const progressPercentage = computed(() => task.value?.progress.percentage ?? 0);
const queryCount = computed(() => task.value?.progress.queryCount ?? 0);
const queryErrors = computed(() => task.value?.errors ?? []);
const taskName = computed(() => task.value ? taskLabel(task.value, t) : t('database.importSchema'));

const formattedQueryErrors = computed(() => {
   return queryErrors.value.map(err =>
      `Time: ${formatDateTime(err.time, 'HH:mm:ss.S')} (${err.time})\nError: ${err.message}`
   ).join('\n\n');
});

const startImport = async () => {
   isImporting.value = true;

   const { uid, schema, file } = props;
   taskId.value = uidGen('T');
   tasksStore.setDialogTask(props.dialogKey, taskId.value);

   try {
      completed.value = false;
      const { status, response } = await Schema.import({
         taskId: taskId.value,
         uid,
         type: getWorkspace(uid).client,
         schema,
         file
      });

      if (status === 'success')
         progressStatus.value = response.cancelled ? t('general.aborted') : t('general.completed');
      else {
         progressStatus.value = response;
         // Minimized, the notification of the end of the task tells it (useTaskNotifications)
         if (!minimized.value) addNotification({ status: 'error', message: response });
         useConsoleStore().putLog('debug', {
            level: 'error',
            process: 'worker',
            message: response,
            date: new Date()
         });
      }
      refreshSchema({ uid, schema });
      completed.value = true;
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
      useConsoleStore().putLog('debug', {
         level: 'error',
         process: 'worker',
         message: err.stack,
         date: new Date()
      });
   }

   isImporting.value = false;
};

const onKey = (e: KeyboardEvent) => {
   // Minimized, or under the close confirmation (which handles its own Esc): the keys aren't for this dialog
   if (minimized.value || isCloseConfirm.value) return;
   e.stopPropagation();
   if (e.key === 'Escape')
      requestClose();
};

onMounted(() => {
   window.addEventListener('keydown', onKey);
   startImport();
});

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});
</script>

<style lang="scss" scoped>
.modal {
  .modal-container {
    max-width: 800px;
  }

  .modal-body {
    max-height: 60vh;
    display: flex;
    flex-direction: column;
  }

  .modal-footer {
    display: flex;
  }
}

.progress-status {
  font-style: italic;
  font-size: 80%;
}
</style>
