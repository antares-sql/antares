<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container table-file p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="table+down"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.newTableFromFile') }}</span>
                  </div>
               </div>
               <a
                  v-if="!isCreating || taskId"
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body py-0">
               <form @submit.prevent>
                  <fieldset class="table-file__toolbar" :disabled="isCreating">
                     <button
                        type="button"
                        class="btn btn-dark d-flex table-file__file"
                        :title="filePath"
                        :aria-label="`${t('database.dataFile')}: ${fileName(filePath)}`"
                        @click.stop="chooseFile"
                     >
                        <BaseIcon
                           icon-name="file"
                           :size="18"
                           class="mr-1"
                        />
                        <span class="cut-text">{{ fileName(filePath) }}</span>
                     </button>
                     <label class="table-file__field table-file__name">
                        <span>{{ t('general.name') }}</span>
                        <input
                           ref="nameInput"
                           v-model="tableName"
                           class="form-input"
                           type="text"
                           required
                           @keydown.enter.prevent="createTable"
                        >
                     </label>
                  </fieldset>
                  <fieldset
                     v-if="isCsvFile(filePath)"
                     class="table-file__toolbar pt-0"
                     :disabled="isCreating"
                  >
                     <label class="table-file__field">
                        <span>{{ t('database.fileEncoding') }}</span>
                        <BaseSelect
                           :model-value="options.encoding"
                           class="form-select table-file__option table-file__option--wide"
                           :options="encodings"
                           :aria-label="t('database.fileEncoding')"
                           @update:model-value="setOptions({ encoding: $event })"
                        />
                     </label>
                     <label class="table-file__field">
                        <span>{{ t('database.numbersFormat') }}</span>
                        <BaseSelect
                           :model-value="options.decimal"
                           class="form-select table-file__option"
                           :options="decimals"
                           :aria-label="t('database.numbersFormat')"
                           @update:model-value="setOptions({ decimal: $event })"
                        />
                     </label>
                     <label class="table-file__field">
                        <span>{{ t('database.emptyCells') }}</span>
                        <BaseSelect
                           :model-value="options.emptyCells ?? 'null'"
                           class="form-select table-file__option"
                           :options="emptyCellsOptions"
                           :aria-label="t('database.emptyCells')"
                           @update:model-value="options = { ...options, emptyCells: $event }"
                        />
                     </label>
                  </fieldset>
               </form>
               <div class="table-file__content" :aria-busy="isLoading">
                  <p
                     v-if="error"
                     class="table-file__error"
                     role="alert"
                  >
                     {{ error }}
                  </p>
                  <p v-else-if="!preview || (!isNative && !columns)" class="table-file__reading">
                     {{ t('database.readingFile') }}
                  </p>
                  <fieldset
                     v-else-if="!isNative"
                     class="table-file__scroll"
                     :class="{'is-loading': isLoading}"
                     :disabled="isCreating"
                  >
                     <table class="table table-file__grid">
                        <thead>
                           <tr>
                              <th scope="col">
                                 {{ t('database.fileColumn') }}
                              </th>
                              <th scope="col">
                                 {{ t('general.name') }}
                              </th>
                              <th scope="col">
                                 {{ t('database.type') }}
                              </th>
                              <th scope="col">
                                 {{ t('database.length') }}
                              </th>
                              <th scope="col">
                                 {{ t('database.firstValue') }}
                              </th>
                           </tr>
                        </thead>
                        <tbody>
                           <tr v-for="(column, i) in columns" :key="i">
                              <th scope="row" class="table-file__column">
                                 <div class="table-file__mono cut-text" :title="column.fileColumn">
                                    {{ column.fileColumn || '—' }}
                                 </div>
                                 <div class="table-file__type cut-text" :title="preview.columns[i].type">
                                    <span :class="typeClass(preview.columns[i].type)">{{ preview.columns[i].type }}</span>
                                 </div>
                              </th>
                              <td>
                                 <input
                                    v-model="column.name"
                                    class="form-input"
                                    :class="{'is-error': problemIndexes.includes(i)}"
                                    type="text"
                                    :aria-label="t('database.columnNameOf', { column: column.fileColumn || i + 1 })"
                                    :aria-invalid="problemIndexes.includes(i) || undefined"
                                 >
                              </td>
                              <td>
                                 <BaseSelect
                                    v-model="column.type"
                                    :options="dataTypes"
                                    group-label="group"
                                    group-values="types"
                                    option-label="name"
                                    option-track-by="name"
                                    class="form-select text-uppercase"
                                    :aria-label="t('database.columnTypeOf', { column: column.name })"
                                    @change="fitLength(column)"
                                 />
                              </td>
                              <td>
                                 <input
                                    v-if="takesLength(column.type)"
                                    v-model.number="column.length"
                                    class="form-input"
                                    type="number"
                                    min="1"
                                    :aria-label="t('database.columnLengthOf', { column: column.name })"
                                 >
                                 <span v-else class="table-file__hint">—</span>
                              </td>
                              <td>
                                 <span class="table-file__hint cut-text" :title="column.sample ?? 'NULL'">{{ column.sample ?? 'NULL' }}</span>
                              </td>
                           </tr>
                        </tbody>
                     </table>
                  </fieldset>
                  <BaseDataTable
                     v-else
                     class="table-file__preview"
                     :class="{'is-loading': isLoading}"
                     :label="t('database.filePreview')"
                     :columns="preview.columns"
                     :rows="preview.rows"
                     show-types
                  />
               </div>
            </div>
            <div class="modal-footer table-file__footer">
               <span
                  v-if="problemMessage"
                  class="table-file__blocking"
                  role="status"
               >
                  <BaseIcon
                     icon-name="alert-triangle"
                     :size="16"
                     class="mr-1"
                  />
                  {{ problemMessage }}
               </span>
               <span
                  v-else-if="taskId"
                  class="table-file__progress"
                  role="status"
               >{{ importProgress }}</span>
               <span class="table-file__spacer" />
               <button
                  v-if="taskId"
                  class="btn btn-error"
                  @click.stop="tasksStore.cancel(taskId)"
               >
                  {{ t('tasks.stop') }}
               </button>
               <button
                  v-else
                  class="btn btn-primary"
                  :class="{'loading': isCreating}"
                  :disabled="!canCreate"
                  @click.stop="createTable"
               >
                  {{ t('database.createTable') }}
               </button>
               <button class="btn btn-link" @click.stop="isCreating && !taskId ? cancelCreation() : closeModal()">
                  {{ taskId ? t('database.continueInBackground') : t('general.cancel') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { TypesGroup } from 'common/interfaces/antares';
import { CsvOptions, DataFilePreview } from 'common/interfaces/dataFiles';
import { fileName, isCsvFile, tableNameOf } from 'common/libs/fileDatabases';
import { uidGen } from 'common/libs/uidGen';
import { computed, onBeforeUnmount, onMounted, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseDataTable from '@/components/BaseDataTable.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Application from '@/ipc-api/Application';
import Schema from '@/ipc-api/Schema';
import Tables from '@/ipc-api/Tables';
import { progressiveName } from '@/libs/progressiveName';
import { columnProblems, proposeColumns, ProposedColumn } from '@/libs/tableFromImport';
import { useNotificationsStore } from '@/stores/notifications';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const props = defineProps({
   uid: String,
   schema: String,
   file: String
});

const emit = defineEmits(['close', 'created']);

const { t } = useI18n();
const { trapRef } = useFocusTrap({ disableAutofocus: true });
const { addNotification } = useNotificationsStore();
const { getWorkspace } = useWorkspacesStore();
const tasksStore = useTasksStore();
const { localeString } = useFilters();

const workspace = computed(() => getWorkspace(props.uid));
/** DuckDB reads the file itself, with its types; the other engines get the columns chosen here, then the rows */
const isNative = computed(() => !!workspace.value.customizations.dataFiles);
const fileTypes = computed(() => (isNative.value ? workspace.value.customizations.dataFiles : workspace.value.customizations.dataImport) ?? []);
const extensions = computed(() => [...new Set(fileTypes.value.map(extension => extension.split('.').pop()))]);
const nestedAsJson = computed(() => !!workspace.value.customizations.importTypes?.json);
const dataTypes = computed(() => (workspace.value.dataTypes ?? []) as unknown as TypesGroup[]);

const encodings = [
   { value: 'utf-8', label: 'UTF-8' },
   { value: 'utf-16', label: 'UTF-16' },
   { value: 'latin-1', label: 'Latin-1 (ISO 8859-1)' },
   { value: 'windows-1252', label: 'Windows-1252' }
];
const decimals = [
   { value: '.', label: '1,234.56' },
   { value: ',', label: '1.234,56' }
];

const nameInput: Ref<HTMLInputElement> = ref(null);
const filePath = ref('');
const tableName = ref('');
const options = ref<CsvOptions>({ encoding: 'utf-8', decimal: '.' });
const preview = ref<DataFilePreview>(null);
const error = ref('');
const isLoading = ref(false);
const isCreating = ref(false);
const columns = ref<ProposedColumn[]>(null);
const taskId = ref('');

const problems = computed(() => isNative.value || !columns.value ? [] : columnProblems(columns.value));
const problemIndexes = computed(() => problems.value.map(({ index }) => index));
const problemMessage = computed(() => {
   const [first] = problems.value;
   if (!first) return '';
   return first.problem === 'empty'
      ? t('database.emptyColumnName', { n: first.index + 1 })
      : t('database.duplicateColumnName', { name: columns.value[first.index].name.trim() });
});

const canCreate = computed(() => !!preview.value && (isNative.value || !!columns.value) && !problems.value.length &&
   !error.value && !isLoading.value && !isCreating.value && !!tableName.value.trim());

const typeInfo = (name: string) => dataTypes.value.flatMap(group => group.types).find(type => type.name === name);
/** Colors of the types, as in the other grids */
const typeClass = (type: string) => `type-${type.toLowerCase().replace(/\(.*$/, '').replaceAll(' ', '_')}`;
const takesLength = (name: string) => !!typeInfo(name)?.length;
/** A type without a length drops it */
const fitLength = (column: ProposedColumn) => {
   if (!takesLength(column.type)) {
      column.length = undefined;
      column.scale = undefined;
   }
};

const importProgress = computed(() => {
   const task = taskId.value ? tasksStore.getTask(taskId.value) : null;
   const rows = task?.progress.rows ?? 0;
   const percentage = task?.progress.percentage;
   const done = t('database.rowsImportedSoFar', { rows: localeString(rows) }, rows);
   return typeof percentage === 'number' ? `${Math.floor(percentage)}% · ${done}` : done;
});

/** Only the last request counts: the file or the options can change while the previous one is read */
let lastRequest = 0;

const loadPreview = async (csvOptions?: CsvOptions) => {
   const request = ++lastRequest;
   isLoading.value = true;
   if (isNative.value) {
      const { status, response } = await Tables.previewDataFile({ uid: props.uid, file: filePath.value, options: csvOptions });
      if (request !== lastRequest) return;

      isLoading.value = false;
      error.value = status === 'error' ? String(response) : '';
      if (status === 'success') {
         preview.value = response;
         if (response.options) options.value = response.options;
      }
      return;
   }

   // The types come from the preview, the lengths of the texts from the whole file
   const params = { file: filePath.value, options: csvOptions, nestedAsJson: nestedAsJson.value };
   const [previewed, measured] = await Promise.all([Tables.previewImportFile(params), Tables.measureImportFile(params)]);
   if (request !== lastRequest) return;

   isLoading.value = false;
   const failed = [previewed, measured].find(({ status }) => status === 'error');
   error.value = failed ? String(failed.response) : '';
   if (!failed) {
      preview.value = previewed.response;
      if (previewed.response.options) options.value = previewed.response.options;
      columns.value = proposeColumns(previewed.response, measured.response, workspace.value.customizations.importTypes);
   }
};

/** Only for the import: the preview stays as it is */
const emptyCellsOptions = computed(() => [
   { value: 'null', label: 'NULL' },
   { value: 'text', label: t('database.emptyText') }
]);

const setOptions = (changes: Partial<CsvOptions>) => {
   options.value = { ...options.value, ...changes };
   loadPreview({ ...options.value });
};

const setFile = (path: string) => {
   filePath.value = path;
   preview.value = null;
   columns.value = null;

   const names = (workspace.value.structure.find(({ name }) => name === props.schema)?.tables ?? []).map(({ name }) => name);
   const name = tableNameOf(workspace.value.customizations, path);
   tableName.value = names.some(used => used.toLowerCase() === name.toLowerCase()) ? progressiveName(name, names) : name;
   loadPreview();
};

/** Another file: the dialogs of the systems match the last extension only (.csv.gz) */
const chooseFile = async () => {
   const { canceled, filePaths } = await Application.showOpenDialog({
      title: t('database.newTableFromFile'),
      properties: ['openFile'],
      filters: [{ name: t('database.dataFiles'), extensions: extensions.value }]
   });
   if (!canceled && filePaths?.length) setFile(filePaths[0]);
};

let creationTab = '';
let isCancelled = false;

const createTable = async () => {
   if (!canCreate.value) return;
   if (!isNative.value) return createFromImport();
   const table = tableName.value.trim();
   isCreating.value = true;
   isCancelled = false;
   creationTab = uidGen('T');

   const { status, response } = await Tables.createTableFromFile({
      uid: props.uid,
      schema: props.schema,
      table,
      file: filePath.value,
      options: preview.value.options ? { ...options.value } : undefined,
      tabUid: creationTab
   });

   isCreating.value = false;
   if (status === 'success')
      emit('created', table);
   else if (!isCancelled)
      addNotification({ status: 'error', message: String(response) });
};

/** A background task: the dialog shows it, and can be closed while it goes on (it stays in the Tasks list) */
const createFromImport = async () => {
   const table = tableName.value.trim();
   isCreating.value = true;
   taskId.value = uidGen('T');
   const { engine, collation } = defaultOptions();

   const { status, response } = await Tables.createTableFromImport({
      uid: props.uid,
      schema: props.schema,
      table,
      columns: columns.value.map(({ fileColumn, name, type, length, scale }) => ({ fileColumn, name: name.trim(), type, length, scale })),
      file: { file: filePath.value, options: preview.value.options ? { ...options.value } : undefined, nestedAsJson: nestedAsJson.value },
      tableOptions: { engine, collation, comment: '' },
      locale: 'en',
      taskId: taskId.value
   });
   const cancelled = tasksStore.getTask(taskId.value)?.status === 'cancelled';
   isCreating.value = false;
   taskId.value = '';

   if (status === 'success') {
      addNotification({ status: 'success', message: t('database.tableCreatedFromFile', { table, rows: localeString(response) }, response) });
      if (isMounted) emit('created', table);
   }
   else if (!cancelled)
      addNotification({ status: 'error', message: String(response) });
};

/** Engine and collation of a new table: the defaults of the connection, as in the new table tab */
const defaultOptions = () => {
   const { customizations, engines, defaultCollation } = workspace.value;
   return {
      engine: customizations.engines ? engines?.find(engine => engine.isDefault)?.name as string || '' : '',
      collation: customizations.collations ? defaultCollation || '' : ''
   };
};

/** Big files take a while: the table is not created */
const cancelCreation = () => {
   isCancelled = true;
   Schema.killTabQuery({ uid: props.uid, tabUid: creationTab });
};

/** While the rows are written the dialog can be closed: the task goes on in background */
const closeModal = () => {
   if (!isCreating.value || taskId.value) emit('close');
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape') closeModal();
};

window.addEventListener('keydown', onKey);
setFile(props.file);
onMounted(() => nameInput.value.select());
let isMounted = true;
onBeforeUnmount(() => {
   isMounted = false;
   window.removeEventListener('keydown', onKey);
});
</script>

<style scoped lang="scss">
// Same layout as "Insert rows": toolbar of inline fields, grid with small headings, status on the left of the footer
.table-file {
  max-width: 820px;

  &__toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.8rem;
    margin: 0;
    padding: 0.4rem 0;
    border: 0;
    min-width: 0;
  }

  &__file {
    min-width: 0;
    max-width: 16rem;
  }

  &__field {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--text-muted);
    white-space: nowrap;

    .form-select {
      min-width: 9rem;
    }

    // Options of a file: as wide as their longest choice, so the three of them fit in one row
    .table-file__option {
      width: 6.5rem;
      min-width: 0;

      &--wide {
        width: 10rem;
      }
    }
  }

  &__name {
    flex: 1;
    min-width: 12rem;

    .form-input {
      color: var(--body-font-color);
    }
  }

  &__content {
    min-height: 210px; // Doesn't jump while the file is read again
  }

  &__scroll {
    max-height: 50vh;
    overflow: auto;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }

  &__scroll,
  &__preview {
    transition: opacity 0.15s;

    &.is-loading {
      opacity: 0.5;
    }
  }

  &__preview {
    max-height: 280px;
  }

  &__grid {
    table-layout: fixed;

    th,
    td {
      padding: 0.25rem 0.4rem;
      vertical-align: middle;
      border-bottom: 1px solid var(--divider);
    }

    thead th {
      position: sticky;
      top: 0;
      z-index: 1;
      background: var(--bg-surface);
      font-size: 0.6rem;
      font-weight: 500;
      text-transform: uppercase;
      color: var(--text-muted);
    }

    thead th:nth-child(1) { width: 9rem; }
    thead th:nth-child(3) { width: 11rem; }
    thead th:nth-child(4) { width: 5.5rem; }
  }

  &__column {
    text-align: left;
    font-weight: normal;
  }

  &__mono {
    font-family: var(--editor-font-family);
  }

  &__type {
    font-size: 0.6rem;
    font-family: var(--editor-font-family);
    color: var(--text-muted);
  }

  &__hint {
    display: block;
    font-family: var(--editor-font-family);
    font-style: italic;
    color: var(--text-muted);
  }

  &__reading {
    margin: 0.4rem 0;
    color: var(--text-muted);
  }

  &__error {
    margin: 0.4rem 0;
    color: var(--error);
    max-height: 190px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  &__footer {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  &__spacer {
    flex: 1;
  }

  &__blocking {
    display: flex;
    align-items: center;
    color: var(--warning);
    text-align: left;
  }

  &__progress {
    color: var(--text-muted);
  }
}
</style>
