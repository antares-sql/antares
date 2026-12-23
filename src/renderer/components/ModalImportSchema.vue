<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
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
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body pb-0">
               {{ sqlFile }}
               <div v-if="queryErrors.length > 0" class="mt-2">
                  <label>{{ t('database.importQueryErrors', queryErrors.length) }}</label>
                  <textarea
                     v-model="formattedQueryErrors"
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
                  <button class="btn btn-link" @click.stop="closeModal">
                     {{ completed ? t('general.close') : t('general.cancel') }}
                  </button>
               </div>
            </div>
         </div>
      </div>
      <Teleport to="#window-content" />
   </teleport>
</template>

<script setup lang="ts">
import { formatDateTime } from 'common/libs/dates';
import { uidGen } from 'common/libs/uidGen';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Schema from '@/ipc-api/Schema';
import { useConsoleStore } from '@/stores/console';
import { useNotificationsStore } from '@/stores/notifications';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();
// No autofocus: these dialogs had none before getting the focus trap
const { trapRef } = useFocusTrap({ disableAutofocus: true });

const { addNotification } = useNotificationsStore();
const tasksStore = useTasksStore();
const workspacesStore = useWorkspacesStore();

const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const { getWorkspace, refreshSchema } = workspacesStore;

const props = defineProps({
   selectedSchema: String
});

const emit = defineEmits(['close']);

const sqlFile = ref('');
const isImporting = ref(false);
const completed = ref(false);
const progressStatus = ref('Reading');
/** The import is a background task: its progress and errors are in the tasks store */
const taskId = ref('');
const task = computed(() => tasksStore.getTask(taskId.value));
const progressPercentage = computed(() => task.value?.progress.percentage ?? 0);
const queryCount = computed(() => task.value?.progress.queryCount ?? 0);
const queryErrors = computed(() => task.value?.errors ?? []);

const currentWorkspace = computed(() => getWorkspace(selectedWorkspace.value));

const formattedQueryErrors = computed(() => {
   return queryErrors.value.map(err =>
      `Time: ${formatDateTime(err.time, 'HH:mm:ss.S')} (${err.time})\nError: ${err.message}`
   ).join('\n\n');
});

const startImport = async (file: string) => {
   isImporting.value = true;
   sqlFile.value = file;

   const { uid, client } = currentWorkspace.value;
   taskId.value = uidGen('T');
   const params = {
      taskId: taskId.value,
      uid,
      type: client,
      schema: props.selectedSchema,
      file: sqlFile.value
   };

   try {
      completed.value = false;
      const { status, response } = await Schema.import(params);

      if (status === 'success')
         progressStatus.value = response.cancelled ? t('general.aborted') : t('general.completed');
      else {
         progressStatus.value = response;
         addNotification({ status: 'error', message: response });
         useConsoleStore().putLog('debug', {
            level: 'error',
            process: 'worker',
            message: response,
            date: new Date()
         });
      }
      refreshSchema({ uid, schema: props.selectedSchema });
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

const closeModal = async () => {
   let willClose = true;
   if (isImporting.value) {
      willClose = false;
      willClose = await tasksStore.cancel(taskId.value, true);
   }

   if (willClose)
      emit('close');
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape')
      closeModal();
};

window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});

defineExpose({ startImport });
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
