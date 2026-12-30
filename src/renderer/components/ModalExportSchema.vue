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
                        <span class="cut-text">{{ title }}</span>
                     </div>
                  </div>
                  <a
                     v-if="isExporting && task"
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
                  <ModalExportSchemaDifferences
                     v-if="preview"
                     ref="differences"
                     v-model="choices"
                     :preview="preview"
                     :disabled="isExporting || isExported"
                     @update:unresolved="unresolved = $event"
                  />
                  <div v-show="!preview" class="container">
                     <div v-if="canCopy" class="columns mb-1">
                        <div class="col-3">
                           <span id="export-destination" class="form-label">{{ t('database.exportDestination') }}</span>
                        </div>
                        <div
                           class="col-9"
                           role="radiogroup"
                           aria-labelledby="export-destination"
                        >
                           <label
                              v-for="choice in destinations"
                              :key="choice.label"
                              class="form-radio form-inline"
                           >
                              <input
                                 v-model="isCopy"
                                 type="radio"
                                 name="export-destination"
                                 :value="choice.isCopy"
                                 :disabled="isExporting || isExported"
                              ><i class="form-icon" /> {{ choice.label }}
                           </label>
                        </div>
                     </div>
                     <ModalExportSchemaTarget
                        v-if="isCopy"
                        ref="targetForm"
                        v-model="copyTarget"
                        :uid="uid"
                        :schema="schema"
                        :disabled="isExporting || isExported"
                     />
                     <div v-else class="form-horizontal export-file">
                        <div v-if="canCopy" class="form-group">
                           <div class="col-3">
                              <label class="form-label">{{ t('database.targetDatabase') }}</label>
                           </div>
                           <div class="col-9">
                              <BaseSelect
                                 v-model="fileClient"
                                 class="form-select"
                                 :options="fileClients"
                                 :disabled="isExporting || isExported"
                              >
                                 <template #option="{ option }">
                                    <span class="modal-option">
                                       <BaseIcon
                                          :icon-name="option.$data.icon"
                                          :stroke-width="THIN_STROKE"
                                          :size="18"
                                       />
                                       <span>{{ option.label }}</span>
                                    </span>
                                 </template>
                              </BaseSelect>
                           </div>
                        </div>
                        <div class="form-group">
                           <div class="col-3">
                              <label class="form-label">{{ t('general.filePath') }}</label>
                           </div>
                           <div class="col-9">
                              <BasePathInput
                                 :model-value="outputFile"
                                 :label="t('general.filePath')"
                                 :disabled="isExporting || isExported"
                                 @browse="openPathDialog"
                              />
                           </div>
                        </div>
                     </div>
                  </div>

                  <div
                     v-show="!preview"
                     class="columns export-options"
                     :inert="isChecking"
                  >
                     <ModalExportSchemaTables
                        :tables="tables"
                        :selected-table="table"
                        :is-refreshing="isRefreshing"
                        :is-copy="isCopy"
                        :ties-structure="isCopy || isConverted"
                        @refresh="refresh"
                     />
                     <div class="column col-4 right">
                        <h5 class="h5">
                           {{ t('general.options') }}
                        </h5>
                        <template v-if="!isConverted">
                           <span class="h6">{{ t('general.includes') }}:</span>
                           <label
                              v-for="(_, key) in options.includes"
                              :key="key"
                              class="form-checkbox"
                           >
                              <input v-model="options.includes[key]" type="checkbox"><i class="form-icon" /> {{ t(functionTermKey(`database.${String(key).slice(0, -1)}`, clientCustoms), 2) }}
                           </label>
                        </template>
                        <p v-else class="form-input-hint mt-0">
                           {{ t('database.onlyTablesConverted', { engine: clientNames.get(targetClient) }) }}
                           <template v-if="!isCopy && targetCustoms.minSupportedVersion">
                              {{ t('database.fileForVersion', { version: targetCustoms.minSupportedRelease ?? targetCustoms.minSupportedVersion }) }}
                           </template>
                        </p>
                        <fieldset
                           v-if="isCopy && !copyTarget?.isNewSchema && !copyTarget?.newFile"
                           class="mt-4 mb-0"
                           :disabled="isExporting || isExported"
                        >
                           <legend class="h6 mb-1">
                              {{ t('database.existingObjects') }}:
                           </legend>
                           <label class="form-radio">
                              <input
                                 v-model="replaceExisting"
                                 type="radio"
                                 name="copy-existing"
                                 :value="false"
                              ><i class="form-icon" /> {{ t('database.stopIfExisting') }}
                           </label>
                           <label class="form-radio">
                              <input
                                 v-model="replaceExisting"
                                 type="radio"
                                 name="copy-existing"
                                 :value="true"
                              ><i class="form-icon" /> {{ t('database.replaceExisting') }}
                           </label>
                        </fieldset>
                        <div v-if="!isCopy && targetCustoms.exportSchemaCreation" class="mt-4">
                           <label class="form-checkbox mb-0">
                              <input
                                 v-model="options.includeSchema"
                                 type="checkbox"
                                 aria-describedby="export-create-schema-hint"
                              ><i class="form-icon" /> {{ t('database.createSchemaInDump') }}
                           </label>
                           <p id="export-create-schema-hint" class="form-input-hint mt-0">
                              {{ t(targetCustoms.exportTargetSchema ? 'database.createSchemaIfMissingHint' : 'database.createSchemaInDumpHint') }}
                           </p>
                        </div>
                        <div v-if="hasSchemaName">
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
                        <div v-if="!isCopy && targetCustoms.exportByChunks">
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
                        <div v-if="clientCustoms.exportCompatibility && !isConverted" class="mt-4">
                           <label class="form-checkbox mb-0">
                              <input
                                 type="checkbox"
                                 aria-describedby="export-compatibility-hint"
                                 :checked="options.compatibility || isCompatibilityNeeded"
                                 :disabled="isCompatibilityNeeded"
                                 @change="options.compatibility = !options.compatibility"
                              ><i class="form-icon" /> {{ t(isCopy ? 'database.compatibleCopy' : 'database.compatibleExport') }}
                           </label>
                           <p id="export-compatibility-hint" class="form-input-hint mt-0">
                              {{ t(isCompatibilityNeeded ? 'database.compatibleCopyNeeded' : isCopy ? 'database.compatibleCopyHint' : 'database.compatibleExportHint') }}
                           </p>
                        </div>

                        <div v-if="!isCopy" class="h6 mb-2 mt-4">
                           {{ t('general.outputFormat') }}:
                        </div>
                        <div v-if="!isCopy" class="columns">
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
               <div
                  v-if="copyNotice"
                  class="copy-notice"
                  :role="copyNotice.isError ? 'alert' : 'status'"
               >
                  <BaseIcon
                     icon-name="alert-triangle"
                     class="mr-1"
                     :class="copyNotice.isError ? 'text-error' : 'text-warning'"
                     :size="18"
                  />
                  <div>
                     <p>{{ copyNotice.text }}</p>
                     <ul v-if="copyNotice.items?.length">
                        <li v-for="item in copyNotice.items" :key="item">
                           {{ item }}
                        </li>
                     </ul>
                  </div>
               </div>
               <div class="modal-footer columns">
                  <div class="column col modal-progress-wrapper text-left">
                     <div v-if="isChecking" class="export-progress">
                        <span class="progress-status">{{ checkStatus }}</span>
                        <progress
                           class="progress d-block"
                           :value="checkPercentage"
                           max="100"
                        />
                     </div>
                     <div v-else-if="progressPercentage > 0 || (isCopy && task)" class="export-progress">
                        <span class="progress-status">
                           {{ [`${progressPercentage}%`, progressStatus].filter(Boolean).join(' - ') }}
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
                        :class="isExported && !newConnection ? 'btn-primary' : 'btn-link'"
                        @click.stop="requestClose"
                     >
                        {{ t('general.close') }}
                     </button>
                     <button
                        v-if="newConnection"
                        class="btn btn-primary mr-2"
                        @click.stop="saveNewConnection"
                     >
                        {{ t('database.saveAsConnection') }}
                     </button>
                     <button
                        v-if="isChecking"
                        class="btn btn-link mr-2"
                        @click.stop="stopCheck"
                     >
                        {{ t('general.cancel') }}
                     </button>
                     <button
                        v-if="preview && !isExported"
                        class="btn btn-link mr-2"
                        :disabled="isExporting"
                        @click.stop="backToOptions"
                     >
                        {{ t('general.back') }}
                     </button>
                     <!-- Hidden after a completed export: a second click would overwrite the file -->
                     <button
                        v-if="!isExported"
                        v-tooltip="{ content: copyObstacle, disabled: !copyObstacle }"
                        class="btn btn-primary mr-2"
                        :class="{'loading': isExporting || isChecking, 'is-busy': copyObstacle}"
                        :disabled="isExporting || isChecking || isRefreshing || (isCopy ? !canStartCopy : !outputFile || (isConverted && !hasTables))"
                        :aria-disabled="copyObstacle ? 'true' : undefined"
                        autofocus
                        @click.prevent="isConverted && !preview ? check() : isCopy ? startCopy() : startExport()"
                     >
                        {{ t(isConverted && !preview ? 'database.differences.check' : isCopy ? 'general.copy' : 'database.export') }}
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
      <ConfirmModal
         v-if="conflictsToReplace"
         :confirm-text="t('database.replaceAndCopy')"
         :disable-autofocus="true"
         @confirm="confirmReplace"
         @hide="conflictsToReplace = null"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1 text-warning"
                  :size="24"
               /> {{ t('database.replaceExistingTitle') }}
            </div>
         </template>
         <template #body>
            <p class="mb-2">
               {{ t('database.replaceExistingWarning', { destination: targetName }) }}
            </p>
            <ul class="copy-conflicts">
               <li v-for="conflict in conflictsToReplace" :key="conflictKey(conflict)">
                  {{ conflictLabel(conflict) }}
               </li>
            </ul>
            <p class="mb-0">
               {{ t('database.replaceExistingLoss') }}
            </p>
         </template>
      </ConfirmModal>
   </Teleport>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ClientCode, ConnectionParams, SchemaInfos } from 'common/interfaces/antares';
import { ConversionChoices, ConversionPreview } from 'common/interfaces/conversion';
import { conflictKey, CopyConflict, PreviewCopyProgress } from 'common/interfaces/copy';
import { Customizations } from 'common/interfaces/customizations';
import { ExportConversion, ExportFormat, ExportOptions, TableParams } from 'common/interfaces/exporter';
import { clientNames } from 'common/libs/clientNames';
import { isConversion } from 'common/libs/conversion/convertSchema';
import { needsCompatibility } from 'common/libs/copyCompatibility';
import { formatDateTime } from 'common/libs/dates';
import { uidGen } from 'common/libs/uidGen';
import type { FileFilter } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { computed, nextTick, onBeforeUnmount, Ref, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BasePathInput from '@/components/BasePathInput.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalExportSchemaDifferences from '@/components/ModalExportSchemaDifferences.vue';
import ModalExportSchemaTables from '@/components/ModalExportSchemaTables.vue';
import ModalExportSchemaTarget from '@/components/ModalExportSchemaTarget.vue';
import ModalTaskCloseConfirm from '@/components/ModalTaskCloseConfirm.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { useTaskDialog } from '@/composables/useTaskDialog';
import Application from '@/ipc-api/Application';
import Schema from '@/ipc-api/Schema';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { CopyTarget, withStructure } from '@/libs/copyTarget';
import { defaultExportDirectory } from '@/libs/exportDirectory';
import { replaceExportExtension } from '@/libs/exportPath';
import { functionTermKey } from '@/libs/functionTerm';
import { THIN_STROKE } from '@/libs/icons';
import { aimAtTasksIcon, taskLabel, warningText } from '@/libs/tasks';
import { useConnectionsStore } from '@/stores/connections';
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
   refreshSchema,
   refreshStructure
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
/** The objects after the tables are not always counted: once completed, it's all done */
const progressPercentage = computed(() => isExported.value ? 100 : task.value?.progress.percentage ?? 0);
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
      case 'FINISHING':
         return t('database.finishingCopy');
      default:
         return '';
   }
});
const tables: Ref<TableParams[]> = ref([]);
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
const isCodeUnchanged = computed(() => !isConverted.value && !!targetSchema.value.trim() && targetSchema.value.trim() !== selectedSchema.value &&
   Object.values(options.value.includes).some(Boolean));
// Copy to another connection
const isCopy = ref(false);
const canCopy = computed(() => !!clientCustoms.value.copyTo?.length);
const destinations = computed(() => [
   { isCopy: false, label: t('database.destinationFile') },
   { isCopy: true, label: t('connection.connection') }
]);
const title = computed(() => t(isCopy.value ? 'database.copySchema' : 'database.exportSchema'));
const targetForm = ref<InstanceType<typeof ModalExportSchemaTarget>>(null);
const copyTarget = ref<CopyTarget | null>(null);
const targetWorkspace = computed(() => copyTarget.value ? getWorkspace(copyTarget.value.uid) : undefined);
const { getConnectionName, getConnectionByUid, addConnection } = useConnectionsStore();
const targetName = computed(() => {
   if (!copyTarget.value || copyTarget.value.newFile) return ''; // Nothing to replace in a new file
   const connection = getConnectionName(copyTarget.value.uid);
   return clientCustoms.value.schemas ? `${connection} › ${copyTarget.value.schema}` : connection;
});
/** Chosen at every opening: replacing is never the default */
const replaceExisting = ref(false);
const conflictsToReplace = ref<CopyConflict[] | null>(null);
const { importReason } = useBusyElements();
const copyBusy = computed(() => isCopy.value && copyTarget.value && !isExporting.value ? importReason(copyTarget.value.uid) : null);
const hasTables = computed(() => tables.value.some(item => item.includeStructure));
const canStartCopy = computed(() => !!copyTarget.value &&
   (hasTables.value || (!isConverted.value && Object.values(options.value.includes).some(Boolean))));

// Another type of database: what changes is shown before the copy, or the export
/** Database the file is for: the one of the connection, unless the user chooses another */
const fileClient = ref<ClientCode>(currentWorkspace.value.client);
const fileClients = computed(() => {
   const own = currentWorkspace.value.client;
   return [...clientNames]
      .filter(([client]) => client === own || clientCustoms.value.copyTo.includes(client) || customizations[client].conversion)
      .map(([value, label]) => ({ value, label, icon: customizations[value].connectionIcon }));
});
const targetClient = computed(() => isCopy.value ? copyTarget.value?.newFile?.client ?? targetWorkspace.value?.client : fileClient.value);
const isConverted = computed(() => !!targetClient.value && isConversion(clientCustoms.value, targetClient.value));
/** The options of a file are the ones of the database it's for */
const targetCustoms = computed<Customizations>(() => isConverted.value ? customizations[targetClient.value] : clientCustoms.value);
/** The names of the file have their schema, or it creates one: from another database it can have a name that means nothing */
const hasSchemaName = computed(() => !isCopy.value &&
   (targetCustoms.value.exportTargetSchema || (isConverted.value && targetCustoms.value.exportSchemaCreation && options.value.includeSchema)));
const preview = ref<ConversionPreview | null>(null);
const choices = ref<ConversionChoices>({});
const unresolved = ref(0);
const differences = ref<InstanceType<typeof ModalExportSchemaDifferences>>(null);
/** Task of the check in progress: empty if none */
const checkId = ref('');
const isChecking = computed(() => !!checkId.value);
const checkProgress = ref<PreviewCopyProgress | null>(null);
const checkPercentage = computed(() => checkProgress.value ? checkProgress.value.done / checkProgress.value.total * 100 : 0);
const checkStatus = computed(() => checkProgress.value
   ? t(`database.differences.${checkProgress.value.isReadingRows ? 'checkingRows' : 'checking'}`, { table: checkProgress.value.table })
   : '');
const copyObstacle = computed(() => copyBusy.value || (preview.value && unresolved.value ? t('database.differences.solveFirst') : null));

const copiedTables = () => tables.value.map(({ table, includeStructure, includeContent }) => ({ table, includeStructure, includeContent }));

const stopCheck = () => {
   if (checkId.value) Schema.cancelPreviewCopy(checkId.value);
   checkId.value = '';
};

const check = async () => {
   if (isCopy.value && (!copyTarget.value || copyBusy.value)) return;
   const id = uidGen('P');
   const newFile = copyTarget.value?.newFile;
   const target = isCopy.value && !newFile
      ? { targetUid: copyTarget.value.uid, targetSchema: copyTarget.value.schema, isNewSchema: copyTarget.value.isNewSchema }
      : { targetClient: targetClient.value };
   checkId.value = id;
   checkProgress.value = null;
   stoppedNotice.value = null;
   endStatus.value = '';
   taskId.value = '';

   const { status, response } = await Schema.previewCopy({
      taskId: id, uid: props.uid, schema: props.schema, ...target, tables: copiedTables()
   }, progress => {
      checkProgress.value = progress;
   }).catch((err): Awaited<ReturnType<typeof Schema.previewCopy>> => ({ status: 'error', response: err.stack }));

   if (checkId.value !== id) return; // Stopped, or another destination
   checkId.value = '';
   if (status === 'error') stoppedNotice.value = { text: String(response), isError: true };
   else if ('model' in response) {
      const existing = response.existing.map((name): CopyConflict => ({ type: 'table', name }));
      if (existing.length && !replaceExisting.value) {
         stoppedNotice.value = { text: `${t('database.copyConflicts')}\n${existing.map(conflictLabel).join(', ')}`, isError: true };
         return;
      }
      preview.value = response;
      await nextTick();
      if (isKeyboardModality()) differences.value?.focus();
   }
};

const backToOptions = () => {
   preview.value = null;
   stoppedNotice.value = null;
   taskId.value = '';
   endStatus.value = '';
};
/** Another server or an older version: decided by Antares */
const isCompatibilityNeeded = computed(() => isCopy.value
   ? !!targetWorkspace.value?.version && needsCompatibility(
      { client: currentWorkspace.value.client, version: currentWorkspace.value.version },
      { client: targetWorkspace.value.client, version: targetWorkspace.value.version }
   )
   : fileClient.value !== currentWorkspace.value.client && !isConverted.value);

interface CopyNotice { text: string; items?: string[]; isError: boolean }
const stoppedNotice = ref<CopyNotice | null>(null);
const copyNotice = computed<CopyNotice | null>(() => {
   if (stoppedNotice.value) return stoppedNotice.value;
   const warnings = isExported.value ? task.value?.warnings ?? [] : [];
   return warnings.length ? { text: t('tasks.warningsTitle'), items: warnings.map(warning => warningText(warning, t)), isError: false } : null;
});
watch([isCopy, copyTarget, replaceExisting, fileClient], () => {
   stoppedNotice.value = null;
   stopCheck();
   choices.value = {}; // Of the other destination
});
watch(isCopy, () => {
   if (!isCopy.value) copyTarget.value = null;
   else tables.value.forEach(item => withStructure(item, 'includeContent'));
});
watch(fileClient, () => {
   if (isConverted.value) tables.value.forEach(item => withStructure(item, 'includeContent', true));
   // The names of the dump need their schema: created when missing, unless the user doesn't want it
   options.value.includeSchema = !!targetCustoms.value.exportTargetSchema;
   targetSchema.value = (isConverted.value && targetCustoms.value.defaultSchema) || props.schema;
});

const conflictLabel = ({ type, name }: CopyConflict) =>
   `${name} (${t(type === 'function' ? functionTermKey('database.function', clientCustoms.value) : `database.${type === 'procedure' ? 'storedRoutine' : type}`, 1)})`;

/** `replace`: what the user accepted to lose. Nothing is written if the destination has something else */
const startCopy = async (replace: string[] = []) => {
   if (!copyTarget.value || copyObstacle.value) return;
   const { uid: targetUid, schema: targetSchema, isNewSchema, newFile } = copyTarget.value;
   if (newFile) settingsStore.changeExportDirectory(path.dirname(newFile.databasePath));
   isExporting.value = true;
   endStatus.value = '';
   stoppedNotice.value = null;
   taskId.value = uidGen('T');
   tasksStore.setDialogTask(props.dialogKey, taskId.value);

   const { status, response } = await Schema.copy({
      taskId: taskId.value,
      uid: props.uid,
      schema: props.schema,
      targetUid,
      targetSchema,
      isNewSchema,
      newFile,
      tables: copiedTables(),
      includes: isConverted.value ? {} : options.value.includes,
      ...(preview.value ? { facts: preview.value.facts, choices: choices.value } : {}),
      compatibility: options.value.compatibility,
      replace
   }).catch((err): Awaited<ReturnType<typeof Schema.copy>> => ({ status: 'error', response: err.stack }));

   if (status === 'success' && response.conflicts) {
      if (replaceExisting.value) conflictsToReplace.value = response.conflicts;
      else stoppedNotice.value = { text: `${t('database.copyConflicts')}\n${response.conflicts.map(conflictLabel).join(', ')}`, isError: true };
   }
   else {
      if (status === 'success') {
         endStatus.value = response.cancelled ? t('general.aborted') : t('general.completed');
         isExported.value = !response.cancelled;
      }
      else {
         endStatus.value = t('tasks.failed');
         stoppedNotice.value = { text: String(response), isError: true };
         useConsoleStore().putLog('debug', { level: 'error', process: 'worker', message: String(response), date: new Date() });
      }
      if (isNewSchema) refreshStructure(targetUid);
      else if (!newFile) refreshSchema({ uid: targetUid, schema: targetSchema });
   }
   isExporting.value = false;
};

/** The database just created, not among the connections yet */
const newConnection = computed(() => isExported.value && copyTarget.value?.newFile && !getConnectionByUid(copyTarget.value.uid) ? copyTarget.value : null);

const saveNewConnection = async () => {
   const { uid, newFile: { client, databasePath } } = newConnection.value;
   const { extensions } = getConnectionByUid(props.uid);
   const connection = {
      uid,
      name: '',
      client,
      databasePath,
      ask: false,
      readonly: false,
      // What the copied objects need
      ...(extensions && !isConverted.value ? { extensions } : {})
   } as ConnectionParams;
   addConnection(connection);
   close();
   workspacesStore.selectWorkspace(uid);
   await nextTick(); // Its workspace is there
   workspacesStore.connectWorkspace(connection);
};

const confirmReplace = () => {
   const accepted = conflictsToReplace.value.map(conflictKey);
   conflictsToReplace.value = null;
   startCopy(accepted);
};

const isConfirmOverwrite = ref(false);

/** An existing file is replaced only once the user confirms it */
const startExport = () => {
   if (copyObstacle.value) return;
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
      compatibility: options.value.compatibility || isCompatibilityNeeded.value,
      targetSchema: (hasSchemaName.value && targetSchema.value.trim()) || undefined,
      ...(preview.value ? { includes: {}, convertTo: { client: fileClient.value, facts: preview.value.facts, choices: choices.value } } : {})
   } as ExportOptions & { uid: string; type: ClientCode; overwrite: boolean; taskId: string; convertTo?: ExportConversion };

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
const taskName = computed(() => task.value ? taskLabel(task.value, t) : title.value);

const onKey = (e: KeyboardEvent) => {
   // Minimized, or under the close confirmation (which handles its own Esc): the keys aren't for this dialog
   if (minimized.value || isCloseConfirm.value) return;
   e.stopPropagation();
   // Escape over a confirmation closes only that one
   if (e.key === 'Escape' && !isConfirmOverwrite.value && !conflictsToReplace.value && !targetForm.value?.cancelAsking())
      requestClose();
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
   outputFile.value = path.join(await defaultExportDirectory(), fileName);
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
   stopCheck();
});

</script>

<style lang="scss" scoped>
.export-overwrite-file {
  word-break: break-all;
}

// The rows of a connection (ModalExportSchemaTarget), that they replace
.export-file {
  padding: 0 0 0.8rem;

  .form-group {
    margin: 0 -0.4rem;

    + .form-group {
      margin-top: 0.2rem;
    }
  }
}

.export-options {
  flex: 1;
  overflow: hidden;
  // One line: the columns take the height of the body, not of their content
  flex-wrap: nowrap;

  // Options taller than the table list scroll instead of being cut
  .right {
    min-height: 0;
    overflow-y: auto;
  }

  .form-input-hint {
    color: var(--text-muted);
  }
}

.copy-notice {
  display: flex;
  flex-shrink: 0;
  margin: 0.4rem 0.8rem 0;
  // The options it asks to change stay in sight
  max-height: 14vh;
  overflow: auto;
  overflow-wrap: anywhere;
  user-select: text;

  p {
    margin: 0;
    white-space: pre-wrap;
  }

  ul {
    margin: 0 0 0 1rem;
  }

  li {
    margin-top: 0.1rem;
  }
}

.copy-conflicts {
  margin: 0 0 0.4rem 1rem;
  max-height: 30vh;
  overflow-y: auto;
  overflow-wrap: anywhere;
}

.modal {
  .modal-container {
    max-width: 800px;
    max-height: 80vh;
  }

  .modal-body {
    // The same for a file and a connection: the choice doesn't move under the pointer. Only a notice takes from it
    height: 64vh;
    min-height: 0;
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
