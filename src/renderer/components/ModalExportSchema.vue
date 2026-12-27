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
                           icon-name="database+up"
                           class="mr-1"
                           :size="24"
                        />
                        <span class="cut-text">{{ t('database.exportSchema') }}</span>
                     </div>
                  </div>
                  <a
                     v-if="isExporting"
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
                  <div class="container">
                     <div class="columns">
                        <div class="col-3">
                           <label class="form-label">{{ t('general.filePath') }}</label>
                        </div>
                        <div class="col-9">
                           <fieldset class="input-group">
                              <input
                                 v-model="outputFile"
                                 class="form-input"
                                 type="text"
                                 required
                                 readonly
                                 :title="outputFile"
                                 :aria-label="t('general.filePath')"
                                 @click.prevent="openPathDialog"
                              >
                              <button
                                 type="button"
                                 class="btn btn-primary input-group-btn"
                                 @click.prevent="openPathDialog"
                              >
                                 {{ t('general.change') }}
                              </button>
                           </fieldset>
                        </div>
                     </div>
                  </div>

                  <div class="columns export-options">
                     <div class="column col-8 left">
                        <div class="columns mb-2 mt-1 p-vcentered">
                           <div class="column has-icon-right">
                              <input
                                 v-model="searchTerm"
                                 class="form-input input-sm"
                                 type="text"
                                 :aria-label="t('database.searchTables')"
                                 :placeholder="t('database.searchTables')"
                              >
                              <BaseIcon
                                 v-if="!searchTerm"
                                 icon-name="search"
                                 class="form-icon pr-2"
                                 :size="18"
                              />
                              <BaseIcon
                                 v-else
                                 v-button="t('general.clear')"
                                 icon-name="backspace"
                                 class="form-icon c-hand pr-2"
                                 :size="18"
                                 @click="searchTerm = ''"
                              />
                           </div>
                           <div class="column col-auto col-ml-auto">
                              <button
                                 class="btn btn-dark btn-sm pt-1"
                                 :title="t('general.refresh')"
                                 @click="refresh"
                              >
                                 <BaseIcon icon-name="refresh" :size="15" />
                              </button>
                              <button
                                 class="btn btn-dark btn-sm mx-1 pt-1"
                                 :title="t('database.uncheckAllTables')"
                                 :disabled="isRefreshing"
                                 @click="uncheckAllTables"
                              >
                                 <BaseIcon icon-name="checkbox" :size="15" />
                              </button>
                              <button
                                 class="btn btn-dark btn-sm pt-1"
                                 :title="t('database.checkAllTables')"
                                 :disabled="isRefreshing"
                                 @click="checkAllTables"
                              >
                                 <BaseIcon icon-name="checkbox-checked" :size="15" />
                              </button>
                           </div>
                        </div>
                        <div class="workspace-query-results">
                           <div ref="table" class="table table-hover">
                              <div class="thead">
                                 <div class="tr text-center">
                                    <div class="th no-border" :style="'width: 50%;'" />
                                    <div class="th no-border">
                                       <label
                                          class="form-checkbox m-0 px-2 form-inline"
                                          @click.prevent="toggleAllTablesOption('includeStructure')"
                                       >
                                          <input
                                             type="checkbox"
                                             :indeterminate="includeStructureStatus === 2"
                                             :checked="!!includeStructureStatus"
                                          >
                                          <i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="th no-border">
                                       <label
                                          class="form-checkbox m-0 px-2 form-inline"
                                          @click.prevent="toggleAllTablesOption('includeContent')"
                                       >
                                          <input
                                             type="checkbox"
                                             :indeterminate="includeContentStatus === 2"
                                             :checked="!!includeContentStatus"
                                          >
                                          <i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="th no-border">
                                       <label
                                          class="form-checkbox m-0 px-2 form-inline"
                                          @click.prevent="toggleAllTablesOption('includeDropStatement')"
                                       >
                                          <input
                                             type="checkbox"
                                             :indeterminate="includeDropStatementStatus === 2"
                                             :checked="!!includeDropStatementStatus"
                                          >
                                          <i class="form-icon" />
                                       </label>
                                    </div>
                                 </div>
                                 <div class="tr">
                                    <div class="th" :style="'width: 50%;'">
                                       <div class="table-column-title">
                                          <span>{{ t('database.table') }}</span>
                                       </div>
                                    </div>
                                    <div class="th text-center">
                                       <div class="table-column-title">
                                          <span>{{ t('database.structure') }}</span>
                                       </div>
                                    </div>
                                    <div class="th text-center">
                                       <div class="table-column-title">
                                          <span>{{ t('general.content') }}</span>
                                       </div>
                                    </div>
                                    <div class="th text-center">
                                       <div class="table-column-title">
                                          <span>{{ t('database.drop') }}</span>
                                       </div>
                                    </div>
                                 </div>
                              </div>

                              <div class="tbody">
                                 <div
                                    v-for="item in filteredTables"
                                    :key="item.table"
                                    class="tr"
                                    :class="{'selected': item.table === selectedTable}"
                                 >
                                    <div class="td">
                                       {{ item.table }}
                                    </div>
                                    <div class="td text-center">
                                       <label class="form-checkbox m-0 px-2 form-inline">
                                          <input
                                             v-model="item.includeStructure"
                                             type="checkbox"
                                          ><i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="td text-center">
                                       <label class="form-checkbox m-0 px-2 form-inline">
                                          <input
                                             v-model="item.includeContent"
                                             type="checkbox"
                                          ><i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="td text-center">
                                       <label class="form-checkbox m-0 px-2 form-inline">
                                          <input
                                             v-model="item.includeDropStatement"
                                             type="checkbox"
                                          ><i class="form-icon" />
                                       </label>
                                    </div>
                                 </div>
                              </div>
                           </div>
                           <p
                              v-if="searchTerm && !filteredTables.length"
                              class="text-center text-gray mt-2"
                              role="status"
                           >
                              {{ t('database.noMatchingTables') }}
                           </p>
                        </div>
                     </div>
                     <div class="column col-4 right">
                        <h5 class="h5">
                           {{ t('general.options') }}
                        </h5>
                        <span class="h6">{{ t('general.includes') }}:</span>
                        <label
                           v-for="(_, key) in options.includes"
                           :key="key"
                           class="form-checkbox"
                        >
                           <input v-model="options.includes[key]" type="checkbox"><i class="form-icon" /> {{ t(functionTermKey(`database.${String(key).slice(0, -1)}`, clientCustoms), 2) }}
                        </label>
                        <div v-if="clientCustoms.exportSchemaCreation" class="mt-4">
                           <label class="form-checkbox mb-0">
                              <input
                                 v-model="options.includeSchema"
                                 type="checkbox"
                                 aria-describedby="export-create-schema-hint"
                              ><i class="form-icon" /> {{ t('database.createSchemaInDump') }}
                           </label>
                           <p id="export-create-schema-hint" class="form-input-hint mt-0">
                              {{ t(clientCustoms.exportTargetSchema ? 'database.createSchemaIfMissingHint' : 'database.createSchemaInDumpHint') }}
                           </p>
                        </div>
                        <div v-if="clientCustoms.exportTargetSchema">
                           <label class="h6 mt-4 mb-2 d-block" for="export-target-schema">
                              {{ t('database.schemaNameInDump') }}:
                           </label>
                           <input
                              id="export-target-schema"
                              v-model="targetSchema"
                              type="text"
                              class="form-input"
                              :placeholder="schema"
                              :aria-describedby="isCodeUnchanged ? 'export-target-schema-hint' : undefined"
                           >
                           <p
                              v-if="isCodeUnchanged"
                              id="export-target-schema-hint"
                              class="form-input-hint mt-0"
                           >
                              {{ t('database.schemaNameInDumpHint') }}
                           </p>
                        </div>
                        <div v-if="clientCustoms.exportByChunks">
                           <div class="h6 mt-4 mb-2">
                              {{ t('database.newInsertStmtEvery') }}:
                           </div>
                           <div class="columns">
                              <div class="column col-6">
                                 <input
                                    v-model.number="options.sqlInsertAfter"
                                    type="number"
                                    class="form-input"
                                 >
                              </div>
                              <div class="column col-6">
                                 <BaseSelect
                                    v-model="options.sqlInsertDivider"
                                    class="form-select"
                                    :options="[{value: 'bytes', label: 'KiB'}, {value: 'rows', label: t('database.row', 2)}]"
                                 />
                              </div>
                           </div>
                        </div>
                        <div v-if="clientCustoms.exportCompatibility" class="mt-4">
                           <label class="form-checkbox mb-0">
                              <input
                                 v-model="options.compatibility"
                                 type="checkbox"
                                 aria-describedby="export-compatibility-hint"
                              ><i class="form-icon" /> {{ t('database.compatibleExport') }}
                           </label>
                           <p id="export-compatibility-hint" class="form-input-hint mt-0">
                              {{ t('database.compatibleExportHint') }}
                           </p>
                        </div>

                        <div class="h6 mb-2 mt-4">
                           {{ t('general.outputFormat') }}:
                        </div>
                        <div class="columns">
                           <div class="column h5 mb-4">
                              <BaseSelect
                                 v-model="options.outputFormat"
                                 class="form-select"
                                 :options="[
                                    {value: 'sql', label: t('general.singleFile', {ext: '.sql'})},
                                    {value: 'sql.gz', label: t('general.gzipCompressedFile', {ext: '.sql'})},
                                    {value: 'sql.zip', label: t('general.zipCompressedFile', {ext: '.sql'})}
                                 ]"
                              />
                           </div>
                        </div>
                     </div>
                  </div>
               </div>
               <div class="modal-footer columns">
                  <div class="column col modal-progress-wrapper text-left">
                     <div v-if="progressPercentage > 0" class="export-progress">
                        <span class="progress-status">
                           {{ progressPercentage }}% - {{ progressStatus }}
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
                        class="btn mr-2"
                        :class="isExported ? 'btn-primary' : 'btn-link'"
                        @click.stop="requestClose"
                     >
                        {{ t('general.close') }}
                     </button>
                     <!-- Hidden after a completed export: a second click would overwrite the file -->
                     <button
                        v-if="!isExported"
                        class="btn btn-primary mr-2"
                        :class="{'loading': isExporting}"
                        :disabled="isExporting || isRefreshing || !outputFile"
                        autofocus
                        @click.prevent="startExport"
                     >
                        {{ t('database.export') }}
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
      <ConfirmModal
         v-if="isConfirmOverwrite"
         :confirm-text="t('database.replaceFile')"
         :disable-autofocus="true"
         @confirm="confirmOverwrite"
         @hide="isConfirmOverwrite = false"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1 text-warning"
                  :size="24"
               /> {{ t('database.replaceFile') }}
            </div>
         </template>
         <template #body>
            <p class="export-overwrite-file">
               {{ t('database.exportFileExists', { file: outputFile }) }}
            </p>
         </template>
      </ConfirmModal>
   </Teleport>
</template>

<script setup lang="ts">
import { ClientCode, SchemaInfos } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import { ExportFormat, ExportOptions } from 'common/interfaces/exporter';
import { formatDateTime } from 'common/libs/dates';
import { uidGen } from 'common/libs/uidGen';
import type { FileFilter } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { computed, onBeforeUnmount, Ref, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalTaskCloseConfirm from '@/components/ModalTaskCloseConfirm.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { useTaskDialog } from '@/composables/useTaskDialog';
import Application from '@/ipc-api/Application';
import Schema from '@/ipc-api/Schema';
import { replaceExportExtension } from '@/libs/exportPath';
import { functionTermKey } from '@/libs/functionTerm';
import { aimAtTasksIcon, taskLabel } from '@/libs/tasks';
import { useConsoleStore } from '@/stores/console';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

/** One dialog of the tasks store, on the connection, schema and table it was opened for */
const props = defineProps({
   dialogKey: { type: String, required: true },
   uid: { type: String, required: true },
   schema: { type: String, required: true },
   table: { type: String, default: undefined }
});
const { t } = useI18n();

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const settingsStore = useSettingsStore();
const tasksStore = useTasksStore();

// No autofocus: the first control is the read-only path field, highlighted as focused also after a click
const { trapRef } = useFocusTrap({ disableAutofocus: true });

const {
   getWorkspace,
   refreshSchema
} = workspacesStore;

const selectedTable = toRef(props, 'table');
const selectedSchema = toRef(props, 'schema');

const isExporting = ref(false);
/** The export completed: only the close button is left */
const isExported = ref(false);
const isRefreshing = ref(false);
/** The export is a background task: its progress is in the tasks store */
const taskId = ref('');
const task = computed(() => tasksStore.getTask(taskId.value));
const progressPercentage = computed(() => task.value?.progress.percentage ?? 0);
/** Outcome shown once it ended (aborted, completed, the error) */
const endStatus = ref('');
const progressStatus = computed(() => {
   if (endStatus.value) return endStatus.value;
   const item = task.value?.progress.item;
   switch (task.value?.progress.op) {
      case 'PROCESSING':
         return t('database.processingTableExport', { table: item });
      case 'FETCH':
         return t('database.fetchingTableExport', { table: item });
      case 'WRITE':
         return t('database.writingTableExport', { table: item });
      default:
         return '';
   }
});
const tables: Ref<{
   table: string;
   includeStructure: boolean;
   includeContent: boolean;
   includeDropStatement: boolean;
}[]> = ref([]);
const options: Ref<Partial<ExportOptions>> = ref({
   schema: selectedSchema.value,
   includes: {} as Record<string, boolean>,
   outputFormat: 'sql',
   sqlInsertAfter: 250,
   sqlInsertDivider: 'bytes' as 'bytes' | 'rows',
   // Off at every opening: a faithful dump is the default
   compatibility: false,
   includeSchema: false
});
/** Name of the schema written in the dump: the source one if empty */
const targetSchema = ref(props.schema);
/** Full path of the dump, with the extension of the output format */
const outputFile = ref('');

const currentWorkspace = computed(() => getWorkspace(props.uid));
const clientCustoms: Ref<Customizations> = computed(() => currentWorkspace.value.customizations);
const schemaItems = computed(() => {
   const db: SchemaInfos = currentWorkspace.value.structure.find((db: SchemaInfos) => db.name === selectedSchema.value);
   if (db)
      return db.tables.filter(table => table.type === 'table');

   return [];
});
/** Another name goes only in the statements, not in the code of the objects */
const isCodeUnchanged = computed(() => !!targetSchema.value.trim() && targetSchema.value.trim() !== selectedSchema.value &&
   Object.values(options.value.includes).some(Boolean));
type TableOption = 'includeStructure' | 'includeContent' | 'includeDropStatement';

const searchTerm = ref('');
/** Tables whose name contains the search term (case insensitive): the header and the check buttons act on these */
const filteredTables = computed(() => {
   const term = searchTerm.value.trim().toLowerCase();
   if (!term) return tables.value;
   return tables.value.filter(item => item.table.toLowerCase().includes(term));
});
/** 1 = all the listed tables have the option, 2 = some, 0 = none */
const optionStatus = (option: TableOption) => {
   const listed = filteredTables.value;
   if (listed.length && listed.every(item => item[option])) return 1;
   else if (listed.some(item => item[option])) return 2;
   else return 0;
};
const includeStructureStatus = computed(() => optionStatus('includeStructure'));
const includeContentStatus = computed(() => optionStatus('includeContent'));
const includeDropStatementStatus = computed(() => optionStatus('includeDropStatement'));

const isConfirmOverwrite = ref(false);

/** An existing file is replaced only once the user confirms it */
const startExport = () => {
   if (fs.existsSync(outputFile.value))
      isConfirmOverwrite.value = true;
   else
      runExport(false);
};

const confirmOverwrite = () => {
   isConfirmOverwrite.value = false;
   runExport(true);
};

const runExport = async (overwrite: boolean) => {
   isExporting.value = true;
   endStatus.value = '';
   taskId.value = uidGen('T');
   tasksStore.setDialogTask(props.dialogKey, taskId.value);
   const { uid, client } = currentWorkspace.value;
   const params = {
      taskId: taskId.value,
      uid,
      type: client,
      schema: selectedSchema.value,
      outputFile: outputFile.value,
      overwrite,
      tables: [...tables.value],
      ...options.value,
      targetSchema: (clientCustoms.value.exportTargetSchema && targetSchema.value.trim()) || undefined
   } as ExportOptions & { uid: string; type: ClientCode; overwrite: boolean; taskId: string };

   settingsStore.changeExportDirectory(path.dirname(outputFile.value));

   try {
      const { status, response } = await Schema.export(params);

      if (status === 'success') {
         endStatus.value = response.cancelled ? t('general.aborted') : t('general.completed');
         isExported.value = !response.cancelled;
      }
      else {
         endStatus.value = response;
         // Minimized, the notification of the end of the task tells it (useTaskNotifications)
         if (!minimized.value) addNotification({ status: 'error', message: response });
         useConsoleStore().putLog('debug', {
            level: 'error',
            process: 'worker',
            message: response,
            date: new Date()
         });
      }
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

   isExporting.value = false;
};

const close = () => tasksStore.closeDialog(props.dialogKey);
const { minimized, minimize, requestClose, onOverlayClick, stopTask, isCloseConfirm } =
   useTaskDialog(toRef(props, 'dialogKey'), taskId, isExporting, close);
const taskName = computed(() => task.value ? taskLabel(task.value, t) : t('database.exportSchema'));

const onKey = (e: KeyboardEvent) => {
   // Minimized, or under the close confirmation (which handles its own Esc): the keys aren't for this dialog
   if (minimized.value || isCloseConfirm.value) return;
   e.stopPropagation();
   // Escape over the replace confirmation closes only that one
   if (e.key === 'Escape' && !isConfirmOverwrite.value)
      requestClose();
};

/** Sets options of the listed tables only (the search filter hides the others) */
const setListedTables = (values: Partial<Record<TableOption, boolean>>) => {
   for (const item of filteredTables.value)
      Object.assign(item, values);
};

const checkAllTables = () => {
   setListedTables({ includeStructure: true, includeContent: true, includeDropStatement: true });
};

const uncheckAllTables = () => {
   setListedTables({ includeStructure: false, includeContent: false, includeDropStatement: false });
};

const toggleAllTablesOption = (option: TableOption) => {
   setListedTables({ [option]: optionStatus(option) !== 1 });
};

const refresh = async () => {
   isRefreshing.value = true;
   await refreshSchema({ uid: currentWorkspace.value.uid, schema: selectedSchema.value });
   isRefreshing.value = false;
};

const FORMAT_FILTERS: Record<ExportFormat, FileFilter> = {
   sql: { name: 'SQL', extensions: ['sql'] },
   'sql.gz': { name: 'GZIP', extensions: ['gz'] },
   'sql.zip': { name: 'ZIP', extensions: ['zip'] }
};

const openPathDialog = async () => {
   const format = options.value.outputFormat;
   const result = await Application.showSaveDialog({
      defaultPath: outputFile.value,
      filters: [FORMAT_FILTERS[format]]
   });
   if (result && !result.canceled && result.filePath)
      outputFile.value = replaceExportExtension(result.filePath, format);
};

watch(() => options.value.outputFormat, format => {
   if (outputFile.value) outputFile.value = replaceExportExtension(outputFile.value, format);
});

/** Folder of the last export if it still exists, otherwise Downloads */
const defaultDirectory = async () => {
   const dir = settingsStore.exportDirectory;
   return dir && fs.existsSync(dir) ? dir : await Application.getDownloadPathDirectory();
};

(async () => {
   if (!schemaItems.value.length) await refresh();

   window.addEventListener('keydown', onKey);

   if (selectedTable.value) {
      setTimeout(() => {
         const element = document.querySelector<HTMLElement>('.modal.active .selected');

         if (element) {
            const rect = element.getBoundingClientRect();
            const elemTop = rect.top;
            const elemBottom = rect.bottom;
            const isVisible = (elemTop >= 0) && (elemBottom <= window.innerHeight);

            if (!isVisible) {
               element.setAttribute('tabindex', '-1');
               element.focus();
               element.removeAttribute('tabindex');
            }
         }
      }, 100);
   }

   const date = formatDateTime(new Date(), 'YYYY-MM-DD_HH-mm-ss');
   const fileName = `${selectedTable.value || selectedSchema.value}_${date}.${options.value.outputFormat}`;
   outputFile.value = path.join(await defaultDirectory(), fileName);
   tables.value = schemaItems.value.map(item => ({
      table: item.name,
      includeStructure: !selectedTable.value ? true : selectedTable.value === item.name,
      includeContent: !selectedTable.value ? true : selectedTable.value === item.name,
      includeDropStatement: !selectedTable.value ? true : selectedTable.value === item.name
   }));

   // The names of the dump need their schema: created when missing, unless the user doesn't want it
   options.value.includeSchema = !!clientCustoms.value.exportTargetSchema;

   const structure = ['functions', 'views', 'triggers', 'routines', 'schedulers'];

   structure.forEach((feat: keyof Customizations) => {
      const val = clientCustoms.value[feat];
      if (val)
         options.value.includes[feat] = !selectedTable.value;
   });
})();

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});

</script>

<style lang="scss" scoped>
.export-overwrite-file {
  word-break: break-all;
}

.export-options {
  flex: 1;
  overflow: hidden;
  // One line: the columns take the height of the body, not of their content
  flex-wrap: nowrap;

  .left {
    display: flex;
    flex-direction: column;
    flex: 1;
  }

  // Options taller than the table list scroll instead of being cut
  .right {
    min-height: 0;
    overflow-y: auto;
  }

  .form-input-hint {
    color: var(--text-muted);
  }
}

.workspace-query-results {
  flex: 1 0 1px;

  .table {
    width: 100% !important;
  }

  .form-checkbox {
    min-height: 0.8rem;
    padding: 0;

    .form-icon {
      top: 0.1rem;
    }
  }
}

.modal {
  .modal-container {
    max-width: 800px;
    max-height: 80vh;
  }

  .modal-body {
    max-height: 70vh;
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
