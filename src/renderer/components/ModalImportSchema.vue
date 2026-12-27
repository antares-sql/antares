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
                  <form class="form-horizontal" @submit.prevent="startImport">
                     <div class="form-group">
                        <div class="col-3">
                           <label class="form-label">{{ t('general.filePath') }}</label>
                        </div>
                        <div class="col-9">
                           <fieldset class="input-group" :disabled="isStarted">
                              <input
                                 ref="fileInput"
                                 class="form-input"
                                 type="text"
                                 readonly
                                 :value="filePath"
                                 :title="filePath"
                              >
                              <button
                                 type="button"
                                 class="btn btn-primary input-group-btn"
                                 @click.prevent="chooseFile"
                              >
                                 {{ t('general.change') }}
                              </button>
                           </fieldset>
                        </div>
                     </div>
                     <div v-if="hasSchemas" class="form-group">
                        <div class="col-3">
                           <label class="form-label">{{ t('database.destinationSchema') }}</label>
                        </div>
                        <div class="col-9">
                           <BaseSelect
                              v-model="selectedTarget"
                              class="form-select"
                              :options="targetOptions"
                              :max-visible-options="1000"
                              option-label="label"
                              option-track-by="value"
                              :placeholder="t('database.chooseSchema')"
                              :disabled="isStarted"
                           />
                        </div>
                     </div>
                     <template v-if="isNewSchema">
                        <div class="form-group">
                           <div class="col-3">
                              <label class="form-label">{{ t('general.name') }}</label>
                           </div>
                           <div class="col-9">
                              <input
                                 ref="nameInput"
                                 v-model="newSchema.name"
                                 class="form-input"
                                 :class="{ 'is-error': isNameTaken }"
                                 type="text"
                                 :placeholder="t('database.schemaName')"
                                 :aria-invalid="isNameTaken"
                                 :disabled="isStarted"
                                 @keydown.enter.prevent="startImport"
                              >
                              <small
                                 v-if="isNameTaken"
                                 class="text-error"
                                 role="alert"
                              >{{ t('database.schemaAlreadyExists') }}</small>
                           </div>
                        </div>
                        <div v-if="workspace.customizations.collations" class="form-group">
                           <div class="col-3">
                              <label class="form-label">{{ t('database.collation') }}</label>
                           </div>
                           <div class="col-9">
                              <BaseSelect
                                 v-model="newSchema.collation"
                                 class="form-select"
                                 :options="workspace.collations"
                                 :max-visible-options="1000"
                                 option-label="collation"
                                 option-track-by="collation"
                                 :disabled="isStarted"
                              />
                           </div>
                        </div>
                     </template>
                  </form>
                  <div
                     v-if="tablesCount && !isStarted"
                     class="import-notice text-warning"
                     role="status"
                  >
                     <BaseIcon
                        icon-name="alert-triangle"
                        :size="18"
                        class="mr-1"
                     />
                     <span>{{ t(hasSchemas ? 'database.schemaHasTables' : 'database.databaseHasTables', tablesCount) }}</span>
                  </div>
                  <div
                     v-if="createError"
                     class="import-notice text-error"
                     role="alert"
                  >
                     {{ createError }}
                  </div>
                  <div v-if="queryErrors.length > 0" class="mt-2">
                     <label>{{ t('database.importQueryErrors', queryErrors.length) }}</label>
                     <textarea
                        ref="errorsArea"
                        :value="formattedQueryErrors"
                        class="form-input"
                        rows="5"
                        readonly
                     />
                  </div>
               </div>
               <div class="modal-footer columns">
                  <div class="column col modal-progress-wrapper text-left">
                     <div v-if="taskId" class="import-progress">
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
                     <button
                        v-if="!taskId"
                        v-tooltip="{ content: importBusy, disabled: !importBusy }"
                        class="btn btn-primary mr-2"
                        :class="{ loading: isStarted, 'is-busy': importBusy }"
                        :disabled="!canImport"
                        :aria-disabled="importBusy ? 'true' : undefined"
                        @click.stop="startImport"
                     >
                        {{ t('database.import') }}
                     </button>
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
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalTaskCloseConfirm from '@/components/ModalTaskCloseConfirm.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { useTaskDialog } from '@/composables/useTaskDialog';
import Application from '@/ipc-api/Application';
import Schema from '@/ipc-api/Schema';
import { initialImportSchema, isNewSchemaTaken, schemaTablesCount, targetSchemas } from '@/libs/importTarget';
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
const { getWorkspace, refreshSchema, refreshStructure, ensureSchemaLoaded } = useWorkspacesStore();
const { importReason } = useBusyElements();

/** One dialog of the tasks store: it asks where to import `file` (`schema` is the proposed one), then runs the import */
const props = defineProps({
   dialogKey: { type: String, required: true },
   uid: { type: String, required: true },
   schema: { type: String, default: undefined },
   file: { type: String, required: true }
});

/** Option of the select to create the schema: not a valid name */
const NEW_SCHEMA = '\0';

const workspace = computed(() => getWorkspace(props.uid));
const hasSchemas = workspace.value.customizations.schemas;
const filePath = ref(props.file);
const selectedTarget = ref(initialImportSchema(workspace.value.structure, hasSchemas, props.schema));
const newSchema = reactive({ name: '', collation: workspace.value.defaultCollation || '' });
const nameInput = ref<HTMLInputElement>(null);
const fileInput = ref<HTMLInputElement>(null);
/** The tables of the chosen schema are being read */
const isChecking = ref(false);
/** The new schema could not be created: the import didn't start */
const createError = ref('');

const targetOptions = computed(() => [
   { value: NEW_SCHEMA, label: t('database.newSchema') },
   ...targetSchemas(workspace.value.structure).map(name => ({ value: name, label: name }))
]);
const isNewSchema = computed(() => selectedTarget.value === NEW_SCHEMA);
const targetSchema = computed(() => isNewSchema.value ? newSchema.name.trim() : selectedTarget.value);
const tablesCount = computed(() => isNewSchema.value ? 0 : schemaTablesCount(workspace.value.structure, selectedTarget.value));

/** The user confirmed: creating the schema or importing */
const isStarted = ref(false);
const isNameTaken = computed(() => isNewSchema.value && !isStarted.value && isNewSchemaTaken(workspace.value.structure, newSchema.name));
const importBusy = computed(() => isStarted.value ? null : importReason(props.uid));
const canImport = computed(() => !!targetSchema.value && !isNameTaken.value && !isChecking.value && !isStarted.value);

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

const errorsArea = ref<HTMLTextAreaElement>(null);
const scrollToLastError = () => {
   if (errorsArea.value) errorsArea.value.scrollTop = errorsArea.value.scrollHeight;
};

/** The last error stays in view, unless the user scrolled up to read the previous ones */
watch(formattedQueryErrors, () => {
   const area = errorsArea.value;
   // Before the update: the position is the one of the errors already shown
   if (area && area.scrollHeight - area.scrollTop - area.clientHeight < 10) nextTick(scrollToLastError);
});
// First error, or dialog open again after being minimized
watch(errorsArea, scrollToLastError, { flush: 'post' });

const chooseFile = async () => {
   const { canceled, filePaths } = await Application.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'SQL', extensions: ['sql'] }] });
   if (!canceled && filePaths?.length) filePath.value = filePaths[0];
};

/** A long path is cut at its start: the name of the file is what matters */
watch([filePath, fileInput], () => {
   if (fileInput.value) fileInput.value.scrollLeft = fileInput.value.scrollWidth;
}, { flush: 'post' });

/** Its tables are known only once it's loaded: read before the import can start, to warn about them */
watch(selectedTarget, async schema => {
   createError.value = '';
   isChecking.value = false;
   if (isNewSchema.value) {
      nextTick(() => nameInput.value?.focus());
      return;
   }
   if (!schema) return;
   isChecking.value = true;
   await ensureSchemaLoaded({ uid: props.uid, schema });
   if (selectedTarget.value === schema) isChecking.value = false;
}, { immediate: true });

/** Resolves to false, with the reason shown, if the schema can't be created */
const createSchema = async (name: string) => {
   const { status, response } = await Schema.createSchema({ uid: props.uid, name, collation: newSchema.collation });
   if (status === 'success') return true;
   createError.value = String(response);
   return false;
};

const startImport = async () => {
   if (!canImport.value || importBusy.value) return;
   isStarted.value = true;
   createError.value = '';

   const { uid } = props;
   const file = filePath.value;
   const schema = targetSchema.value;
   const isNew = isNewSchema.value;
   if (isNew && !await createSchema(schema)) {
      isStarted.value = false;
      return;
   }

   isImporting.value = true;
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
      if (isNew) refreshStructure(uid);
      else refreshSchema({ uid, schema });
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

.form-group fieldset {
  margin-bottom: 0;
}

.import-notice {
  display: flex;
  align-items: center;
  margin-bottom: 0.4rem;
  overflow-wrap: anywhere;
  user-select: text;
}

.progress-status {
  font-style: italic;
  font-size: 80%;
}
</style>
