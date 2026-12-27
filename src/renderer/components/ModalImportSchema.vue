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
                     <div v-if="entries.length > 1" class="form-group">
                        <div class="col-3">
                           <label class="form-label">{{ t('database.fileInArchive') }}</label>
                        </div>
                        <div class="col-9">
                           <BaseSelect
                              v-model="entry"
                              class="form-select"
                              :options="entries"
                              :max-visible-options="1000"
                              :placeholder="t('database.chooseFileInArchive', { n: entries.length })"
                              :disabled="isStarted"
                           />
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
                  <template v-if="!isStarted">
                     <div
                        v-for="notice in notices"
                        :key="notice"
                        class="import-notice"
                        role="status"
                     >
                        <BaseIcon
                           icon-name="info"
                           :size="18"
                           class="mr-1"
                        />
                        <span>{{ notice }}</span>
                     </div>
                  </template>
                  <div
                     v-if="tablesCount && selectedTarget && !isStarted"
                     class="import-notice text-warning"
                     role="status"
                  >
                     <BaseIcon
                        icon-name="alert-triangle"
                        :size="18"
                        class="mr-1"
                     />
                     <span>{{ t(tablesWarning, tablesCount) }}</span>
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
import { ScriptSchemas } from 'common/interfaces/importer';
import { formatDateTime } from 'common/libs/dates';
import { isSameSchema } from 'common/libs/scriptSchemas';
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
import { FILE_SCHEMAS, importDestination, initialImportSchema, isNewSchemaTaken, NEW_SCHEMA, proposedTarget, schemaTablesCount, SQL_FILES, targetSchemas } from '@/libs/importTarget';
import { aimAtTasksIcon, taskLabel } from '@/libs/tasks';
import { useConnectionsStore } from '@/stores/connections';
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
const { getConnectionByUid } = useConnectionsStore();
const { importReason } = useBusyElements();

/** One dialog of the tasks store: it asks where to import `file` (`schema` is the proposed one), then runs the import */
const props = defineProps({
   dialogKey: { type: String, required: true },
   uid: { type: String, required: true },
   schema: { type: String, default: undefined },
   file: { type: String, required: true }
});

const workspace = computed(() => getWorkspace(props.uid));
const hasSchemas = workspace.value.customizations.schemas;
const filePath = ref(props.file);
const selectedTarget = ref(initialImportSchema(workspace.value.structure, hasSchemas, props.schema));
const newSchema = reactive({ name: '', collation: workspace.value.defaultCollation || '' });
const nameInput = ref<HTMLInputElement>(null);
const fileInput = ref<HTMLInputElement>(null);
/** The tables of the chosen schema are being read */
const isChecking = ref(false);
/** Schemas the file names, null until it's read */
const fileSchemas = ref<ScriptSchemas | null>(null);
/** SQL files of a zip archive, and the one to import when they are more */
const entries = ref<string[]>([]);
const entry = ref('');
/** The file can't be read, or the new schema created, or the import stopped */
const createError = ref('');

const targetOptions = computed(() => {
   const { choice, schemas } = fileSchemas.value ?? { choice: 'any', schemas: [] };
   return [
      ...(['fixed', 'replaceable'].includes(choice)
         ? [{ value: FILE_SCHEMAS, label: t('database.schemaOfFile', { schemas: schemas.join(', ') }, schemas.length) }]
         : []),
      ...(choice === 'fixed'
         ? []
         : [
            { value: NEW_SCHEMA, label: t('database.newSchema') },
            ...targetSchemas(workspace.value.structure).map(name => ({ value: name, label: name }))
         ])
   ];
});
const isNewSchema = computed(() => selectedTarget.value === NEW_SCHEMA);
const targetSchema = computed(() => isNewSchema.value ? newSchema.name.trim() : selectedTarget.value);
const destination = computed(() => importDestination(workspace.value.structure, hasSchemas, selectedTarget.value, targetSchema.value, fileSchemas.value));
/** Existing schemas the import writes in */
const usedSchemas = computed(() => [...new Set([destination.value.schema, ...destination.value.writtenSchemas])]
   .filter(schema => targetSchemas(workspace.value.structure).includes(schema)));
const tablesCount = computed(() => usedSchemas.value.reduce((count, schema) => count + schemaTablesCount(workspace.value.structure, schema), 0));
const tablesWarning = computed(() => !hasSchemas
   ? 'database.databaseHasTables'
   : destination.value.writtenSchemas.length > 1 || fileSchemas.value?.choice === 'partial' ? 'database.schemasHaveTables' : 'database.schemaHasTables');

const notices = computed(() => {
   if (!fileSchemas.value) return [];
   const { choice, databases } = fileSchemas.value;
   const schemas = fileSchemas.value.schemas.join(', ');
   const connected = getConnectionByUid(props.uid)?.database;
   const others = databases.filter(name => name !== connected);
   return [
      ...(choice === 'fixed' ? [t('database.fileDecidesSchema', { schemas })] : []),
      ...(choice === 'replaceable' && ![FILE_SCHEMAS, fileSchemas.value.schemas[0]].includes(selectedTarget.value) ? [t('database.fileHasSchema', { schemas })] : []),
      ...(choice === 'partial' ? [t('database.fileWritesInSchemas', { schemas })] : []),
      ...(others.length ? [t('database.fileUsesDatabases', { databases: others.join(', ') })] : [])
   ];
});

/** The user confirmed: creating the schema or importing */
const isStarted = ref(false);
const isNameTaken = computed(() => isNewSchema.value && !isStarted.value && isNewSchemaTaken(workspace.value.structure, newSchema.name));
const importBusy = computed(() => isStarted.value ? null : importReason(props.uid));
const canImport = computed(() => !!fileSchemas.value && !!targetSchema.value && !isNameTaken.value && !isChecking.value && !isStarted.value);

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
   const { canceled, filePaths } = await Application.showOpenDialog({ properties: ['openFile'], filters: SQL_FILES });
   if (!canceled && filePaths?.length) filePath.value = filePaths[0];
};

/** A long path is cut at its start: the name of the file is what matters */
watch([filePath, fileInput], () => {
   if (fileInput.value) fileInput.value.scrollLeft = fileInput.value.scrollWidth;
}, { flush: 'post' });

/** Where the file can go is known only by reading it */
watch([filePath, entry], async ([file, name], [previousFile]) => {
   fileSchemas.value = null;
   createError.value = '';
   if (file !== previousFile) {
      entries.value = [];
      if (name) {
         entry.value = ''; // Of the previous archive: this runs again
         return;
      }
   }

   const { status, response } = await Schema.readScriptSchemas({ uid: props.uid, type: workspace.value.client, file, entry: name || undefined });
   if (filePath.value !== file || entry.value !== name) return;
   if (status === 'error') {
      createError.value = String(response);
      return;
   }

   entries.value = response.entries;
   if (entries.value.length > 1 && !name) return;
   if (!hasSchemas) {
      fileSchemas.value = { schemas: [], choice: 'any', databases: [] };
      return;
   }

   const { structure, client } = workspace.value;
   // As they are called in the database, where upper and lower case are the same
   const schemas = response.schemas.map(name => structure.find(schema => isSameSchema(schema.name, name, client))?.name ?? name);
   fileSchemas.value = { ...response, schemas };
   selectedTarget.value = proposedTarget(structure, fileSchemas.value, props.schema, selectedTarget.value);
}, { immediate: true });

watch(selectedTarget, () => {
   createError.value = '';
   if (isNewSchema.value) nextTick(() => nameInput.value?.focus());
});

/** The tables of a schema are known only once it's loaded: read before the import can start, to warn about them */
watch(() => usedSchemas.value.join('\0'), async key => {
   isChecking.value = true;
   await Promise.all(usedSchemas.value.map(schema => ensureSchemaLoaded({ uid: props.uid, schema })));
   if (usedSchemas.value.join('\0') === key) isChecking.value = false;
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
   const fileEntry = entry.value || undefined;
   const { client } = workspace.value;
   const target = destination.value;
   const isNew = isNewSchema.value;
   if (isNew && !await createSchema(target.schema)) {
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
         type: client,
         file,
         entry: fileEntry,
         ...target
      });

      if (status === 'success')
         progressStatus.value = response.cancelled ? t('general.aborted') : t('general.completed');
      else {
         progressStatus.value = t('tasks.failed');
         createError.value = String(response);
         useConsoleStore().putLog('debug', {
            level: 'error',
            process: 'worker',
            message: response,
            date: new Date()
         });
      }
      // The file could have created its schemas
      if (isNew || (hasSchemas && target.writtenSchemas.length)) refreshStructure(uid);
      else refreshSchema({ uid, schema: target.schema });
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
