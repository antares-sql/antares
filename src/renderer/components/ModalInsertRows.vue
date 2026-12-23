<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container insert-rows p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="list+plus"
                        :size="24"
                        class="mr-1"
                     />
                     <i18n-t
                        keypath="database.insertRowsInto"
                        tag="span"
                        class="cut-text"
                     >
                        <template #table>
                           <span class="insert-rows__table">{{ table }}</span>
                        </template>
                     </i18n-t>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body py-0">
               <div class="insert-rows__toolbar">
                  <template v-if="canImportFile">
                     <button
                        v-if="!importFile"
                        class="btn btn-dark d-flex"
                        :disabled="isInserting"
                        @click.stop="chooseFile"
                     >
                        <BaseIcon
                           icon-name="file"
                           :size="18"
                           class="mr-1"
                        />
                        <span>{{ t('database.fromFile') }}</span>
                     </button>
                     <div v-else class="insert-rows__file">
                        <BaseIcon icon-name="file" :size="18" />
                        <span class="cut-text" :title="importFile.path">{{ fileName(importFile.path) }}</span>
                        <a
                           v-if="!isInserting"
                           v-button="t('database.removeFile')"
                           class="btn btn-clear c-hand"
                           @click.stop="clearFile"
                        />
                     </div>
                  </template>
                  <button
                     class="btn btn-dark d-flex"
                     :disabled="isInserting"
                     @click.stop="fillWithFakeData"
                  >
                     <BaseIcon
                        icon-name="wand"
                        :size="18"
                        class="mr-1"
                     />
                     <span>{{ t('database.fillWithFakeData') }}</span>
                  </button>
                  <label class="insert-rows__field">
                     <span>{{ t('database.fakeDataLanguage') }}</span>
                     <BaseSelect
                        v-model="fakerLocale"
                        :options="locales"
                        class="form-select"
                        :disabled="!hasGenerators || isInserting"
                        :aria-label="t('database.fakeDataLanguage')"
                     />
                  </label>
               </div>
               <div v-if="importFile || fileError" class="insert-rows__file-row">
                  <template v-if="importFile?.options">
                     <label class="insert-rows__field">
                        <span>{{ t('database.fileEncoding') }}</span>
                        <BaseSelect
                           :model-value="importFile.options.encoding"
                           :options="encodings"
                           class="form-select insert-rows__option insert-rows__option--wide"
                           :disabled="isInserting"
                           :aria-label="t('database.fileEncoding')"
                           @update:model-value="setFileOptions({ encoding: $event })"
                        />
                     </label>
                     <label class="insert-rows__field">
                        <span>{{ t('database.numbersFormat') }}</span>
                        <BaseSelect
                           :model-value="importFile.options.decimal"
                           :options="decimals"
                           class="form-select insert-rows__option"
                           :disabled="isInserting"
                           :aria-label="t('database.numbersFormat')"
                           @update:model-value="setFileOptions({ decimal: $event })"
                        />
                     </label>
                     <label class="insert-rows__field">
                        <span>{{ t('database.emptyCells') }}</span>
                        <BaseSelect
                           :model-value="importFile.options.emptyCells ?? 'null'"
                           :options="emptyCellsOptions"
                           class="form-select insert-rows__option"
                           :disabled="isInserting"
                           :aria-label="t('database.emptyCells')"
                           @update:model-value="importFile.options = { ...importFile.options, emptyCells: $event }"
                        />
                     </label>
                  </template>
                  <span
                     v-if="fileError"
                     class="insert-rows__file-error"
                     role="alert"
                  >{{ fileError }}</span>
                  <span
                     v-else-if="ignoredColumns.length"
                     class="insert-rows__ignored"
                     :title="ignoredColumns.join(', ')"
                  >{{ t('database.fileColumnsIgnored', { columns: ignoredColumns.join(', ') }, ignoredColumns.length) }}</span>
               </div>
               <fieldset :disabled="isInserting">
                  <table class="table insert-rows__grid">
                     <thead>
                        <tr>
                           <th scope="col">
                              {{ t('database.field') }}
                           </th>
                           <th scope="col">
                              {{ t('database.columnOrigin') }}
                           </th>
                           <th scope="col">
                              {{ t('general.value') }}
                           </th>
                        </tr>
                     </thead>
                     <tbody>
                        <InsertRowsColumn
                           v-for="field in fieldsWithState"
                           :key="field.name"
                           v-model:state="states[field.name]"
                           :field="field"
                           :field-length="fieldLength(field)"
                           :key-usage="keyUsageOf(field)"
                           :file-columns="fileColumnNames"
                        />
                     </tbody>
                  </table>
               </fieldset>
               <section ref="previewRef" class="insert-rows__preview">
                  <div class="insert-rows__preview-header">
                     <button
                        class="btn btn-link insert-rows__preview-toggle"
                        :aria-expanded="isPreviewOpen"
                        :disabled="!!blocking"
                        :title="blocking ? blockingMessage : null"
                        @click.stop="togglePreview"
                     >
                        <BaseIcon
                           :icon-name="isPreviewOpen ? 'chevron-down' : 'chevron-right'"
                           :size="18"
                        />
                        {{ t('database.previewSampleRows') }}
                     </button>
                     <button
                        v-if="isPreviewOpen && !blocking"
                        class="btn btn-link"
                        :class="{ 'loading': isPreviewLoading }"
                        @click.stop="loadPreview"
                     >
                        <BaseIcon
                           icon-name="refresh"
                           :size="18"
                           class="mr-1"
                        />
                        {{ t('database.regenerate') }}
                     </button>
                  </div>
                  <template v-if="isPreviewOpen && !blocking">
                     <div v-if="previewError" class="insert-rows__preview-error">
                        {{ previewError }}
                     </div>
                     <BaseDataTable
                        v-else
                        :label="t('database.previewSampleRows')"
                        :columns="fields"
                        :rows="previewCells"
                     />
                  </template>
               </section>
            </div>
            <div class="modal-footer insert-rows__footer">
               <span
                  v-if="blocking"
                  class="insert-rows__blocking"
                  role="status"
               >
                  <BaseIcon
                     icon-name="alert-triangle"
                     :size="16"
                     class="mr-1"
                  />
                  {{ blockingMessage }}
               </span>
               <span
                  v-else-if="importFile && !hasTransactions && !importTaskId"
                  class="insert-rows__blocking"
                  role="status"
               >
                  <BaseIcon
                     icon-name="alert-triangle"
                     :size="16"
                     class="mr-1 insert-rows__warning-icon"
                  />
                  {{ t('database.importWithoutTransactions') }}
               </span>
               <span
                  v-else-if="importTaskId"
                  class="insert-rows__progress"
                  role="status"
               >{{ importProgress }}</span>
               <span class="insert-rows__spacer" />
               <label v-if="!importFile" class="insert-rows__field">
                  <span>{{ t('database.rows') }}</span>
                  <input
                     v-model.number="nInserts"
                     type="number"
                     class="form-input insert-rows__count"
                     min="1"
                     max="1000"
                     :disabled="isInserting"
                  >
               </label>
               <button
                  v-if="importTaskId"
                  class="btn btn-error"
                  @click.stop="stopImport"
               >
                  {{ t('tasks.stop') }}
               </button>
               <button
                  v-else
                  v-tooltip="{ content: importBusy, disabled: !importFile || !importBusy }"
                  class="btn btn-primary"
                  :class="{ 'loading': isInserting, 'is-busy': importFile && importBusy }"
                  :disabled="!!blocking || (!!importFile && !!fileError)"
                  :aria-disabled="importFile && importBusy ? 'true' : undefined"
                  @click.stop="insertRows"
               >
                  {{ importFile ? t('database.importRows') : t('database.insertNRows', { n: nInserts }, nInserts) }}
               </button>
               <button class="btn btn-link" @click.stop="closeModal">
                  {{ importTaskId ? t('database.continueInBackground') : t('general.cancel') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { BLOB, LONG_TEXT, STRUCTURED_TEXT, TEXT } from 'common/fieldTypes';
import { TableField, TableForeign } from 'common/interfaces/antares';
import { CsvOptions, DataFilePreview } from 'common/interfaces/dataFiles';
import { fakerLocales } from 'common/libs/fakerLocales';
import { fileName } from 'common/libs/fileDatabases';
import { uidGen } from 'common/libs/uidGen';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, onMounted, Prop, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseDataTable from '@/components/BaseDataTable.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import InsertRowsColumn from '@/components/InsertRowsColumn.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Application from '@/ipc-api/Application';
import Tables from '@/ipc-api/Tables';
import { applyFileColumns, autofillStates, blockingReason, buildInsertRow, ColumnState, defaultHint, ignoredFileColumns, initialStates, removeFileColumns } from '@/libs/insertRows';
import { useNotificationsStore } from '@/stores/notifications';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: [String, Number],
   schema: String,
   table: String,
   fields: Array as Prop<TableField[]>,
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   rowToDuplicate: Object as Prop<any>,
   keyUsage: Array as Prop<TableForeign[]>,
   /** A file to import the rows from, already chosen (explorer, command palette) */
   file: String
});

const emit = defineEmits(['reload', 'hide']);

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);
const tasksStore = useTasksStore();
const { importReason } = useBusyElements();
const { localeString } = useFilters();

const { trapRef } = useFocusTrap({ disableAutofocus: true });

const states: Ref<Record<string, ColumnState>> = ref(initialStates(props.fields, props.rowToDuplicate));
const nInserts = ref(1);
const isInserting = ref(false);
const fakerLocale = ref('en');
const locales = fakerLocales;

/** Fields rendered once their state exists */
const fieldsWithState = computed(() => props.fields.filter(field => field.name in states.value));

const hasGenerators = computed(() => Object.values(states.value).some(state => state.origin === 'generate'));

const blocking = computed(() => blockingReason(props.fields, states.value));

const blockingMessage = computed(() => {
   if (!blocking.value) return '';
   if (blocking.value.kind === 'empty') return t('database.noColumnsToInsert');
   const n = blocking.value.columns.length;
   return t('database.columnsWithoutValue', { n, columns: blocking.value.columns.join(', ') }, n);
});

watch(nInserts, (val) => {
   if (!val || val < 1)
      nInserts.value = 1;
   else if (val > 1000)
      nInserts.value = 1000;
});

const keyUsageOf = (field: TableField) => props.keyUsage.find(key => key.field === field.name) || null;

const fillWithFakeData = () => {
   states.value = autofillStates(props.fields, states.value, props.keyUsage);
   if (nInserts.value === 1) nInserts.value = 50;
};

const fieldLength = (field: TableField) => {
   if ([...BLOB, ...LONG_TEXT, ...STRUCTURED_TEXT].includes(field.type)) return null;
   else if (TEXT.includes(field.type)) return Number(field.charLength) || null;
   return Number(field.length) || null;
};

/** What the main process needs to generate the rows, for the insert and the preview */
const rowParams = () => {
   const fieldTypes: Record<string, string> = {};
   props.fields.forEach(field => {
      fieldTypes[field.name] = field.type;
   });

   return {
      uid: selectedWorkspace.value,
      schema: props.schema,
      table: props.table,
      row: buildInsertRow(props.fields, states.value, fieldLength),
      fields: fieldTypes,
      locale: fakerLocale.value
   };
};

const previewRef: Ref<HTMLElement> = ref(null);
const isPreviewOpen = ref(false);
const isPreviewLoading = ref(false);
const previewRows: Ref<Record<string, string | null>[]> = ref([]);
const previewError = ref('');

const loadPreview = async () => {
   isPreviewLoading.value = true;
   try {
      const params = rowParams();
      const fileKeys = Object.keys(params.row).filter(key => params.row[key].group === 'file');
      const generatedRow = Object.fromEntries(Object.entries(params.row).filter(([key]) => !fileKeys.includes(key)));
      const { status, response } = await Tables.generateTableFakeRows({ ...params, row: generatedRow });
      previewError.value = status === 'success' ? '' : String(response);
      previewRows.value = status === 'success' ? withFileValues(response, params.row, fileKeys) : [];
   }
   catch (err) {
      previewError.value = err.message;
   }
   isPreviewLoading.value = false;
};

/** The first rows of the file in the columns taken from it */
const withFileValues = (rows: Record<string, string | null>[], row: ReturnType<typeof buildInsertRow>, fileKeys: string[]) => {
   if (!importFile.value) return rows;
   const { columns, rows: fileRows } = importFile.value.preview;
   return fileRows.slice(0, rows.length).map((fileRow, i) => {
      const merged = { ...rows[i] };
      for (const key of fileKeys) merged[key] = fileRow[columns.findIndex(column => column.name === row[key].params.column)] ?? null;
      return merged;
   });
};

const togglePreview = async () => {
   isPreviewOpen.value = !isPreviewOpen.value;
   if (!isPreviewOpen.value) return;
   await loadPreview();
   previewRef.value?.scrollIntoView({ block: 'nearest' });
};

/** Generated values, or what the database will put in a column left out of the INSERT */
const previewCells = computed(() => previewRows.value.map(row => props.fields.map(field => field.name in row
   ? row[field.name]
   : { text: defaultHint(field) || '—', isQuiet: true }
)));

// The open preview follows every change of the columns and of the language: a stale one would mislead.
// Debounced, so typing a value or the generator params doesn't regenerate at every key
let previewTimer: ReturnType<typeof setTimeout> = null;
watch([states, fakerLocale], () => {
   clearTimeout(previewTimer);
   if (!isPreviewOpen.value || blocking.value) return;
   previewTimer = setTimeout(loadPreview, 300);
}, { deep: true });

const insertRows = async () => {
   if (blocking.value) return;
   if (importFile.value) return startImport();
   isInserting.value = true;

   try {
      const { status, response } = await Tables.insertTableFakeRows({ ...rowParams(), repeat: nInserts.value });

      if (status === 'success') {
         closeModal();
         emit('reload');
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isInserting.value = false;
};

// Rows from a file: CSV, JSON or Parquet, read by DuckDB in the main process for every engine

const workspace = computed(() => workspacesStore.getWorkspace(selectedWorkspace.value));
const canImportFile = computed(() => !!workspace.value?.customizations.dataImport?.length);
/** Lists and structs as JSON text, where the engine has no such types */
const nestedAsJson = computed(() => !!workspace.value?.customizations.importTypes?.json);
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

/** Only for the import: the preview stays as it is */
const emptyCellsOptions = computed(() => [
   { value: 'null', label: 'NULL' },
   { value: 'text', label: t('database.emptyText') }
]);

const importFile = ref<{ path: string; options: CsvOptions | null; preview: DataFilePreview } | null>(null);
const fileError = ref('');
/** False when the table can't undo what the import writes (MyISAM): asked once, when a file is chosen */
const hasTransactions = ref(true);
let transactionsAsked = false;
watch(importFile, async file => {
   if (!file || transactionsAsked) return;
   transactionsAsked = true;
   const { status, response } = await Tables.getTableTransactions({ uid: selectedWorkspace.value, schema: props.schema, table: props.table });
   if (status === 'success') hasTransactions.value = response;
});

const fileColumnNames = computed(() => importFile.value ? importFile.value.preview.columns.map(column => column.name) : null);
const ignoredColumns = computed(() => importFile.value ? ignoredFileColumns(states.value, fileColumnNames.value) : []);
const importBusy = computed(() => importReason(selectedWorkspace.value));

/** Only the last request counts: the file or its options can change while the previous one is read */
let lastFileRequest = 0;

const setFile = async (path: string, options?: CsvOptions) => {
   const request = ++lastFileRequest;
   const { status, response } = await Tables.previewImportFile({ file: path, options, nestedAsJson: nestedAsJson.value });
   if (request !== lastFileRequest) return;

   if (status !== 'success') {
      fileError.value = String(response);
      return;
   }
   fileError.value = '';
   const previous = fileColumnNames.value;
   importFile.value = { path, options: response.options, preview: response };
   // New columns (another file, or the header read with another encoding): matched again by name
   const names = response.columns.map(column => column.name);
   if (!previous || previous.join('\n') !== names.join('\n'))
      states.value = applyFileColumns(props.fields, states.value, names);
};

const chooseFile = async () => {
   const extensions = [...new Set(workspace.value.customizations.dataImport.map(extension => extension.split('.').pop()))];
   const { canceled, filePaths } = await Application.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: t('database.dataFiles'), extensions }]
   });
   if (!canceled && filePaths?.length) await setFile(filePaths[0]);
};

const setFileOptions = (changes: Partial<CsvOptions>) => {
   setFile(importFile.value.path, { ...importFile.value.options, ...changes });
};

const clearFile = () => {
   lastFileRequest++;
   states.value = removeFileColumns(props.fields, states.value);
   importFile.value = null;
   fileError.value = '';
};

const importTaskId = ref('');
const importProgress = computed(() => {
   const task = importTaskId.value ? tasksStore.getTask(importTaskId.value) : null;
   const rows = task?.progress.rows ?? 0;
   const percentage = task?.progress.percentage;
   const done = t('database.rowsImportedSoFar', { rows: localeString(rows) }, rows);
   return typeof percentage === 'number' ? `${Math.floor(percentage)}% · ${done}` : done;
});

/** A background task: the dialog shows it, and can be closed while it goes on (it stays in the Tasks list) */
const startImport = async () => {
   if (importBusy.value) {
      addNotification({ status: 'warning', message: importBusy.value });
      return;
   }
   isInserting.value = true;
   importTaskId.value = uidGen('T');
   const { path, options } = importFile.value;
   const table = props.table;

   const { status, response } = await Tables.importFile({ ...rowParams(), file: { file: path, options: options ?? undefined, nestedAsJson: nestedAsJson.value }, taskId: importTaskId.value });
   const cancelled = tasksStore.getTask(importTaskId.value)?.status === 'cancelled';
   isInserting.value = false;
   importTaskId.value = '';

   if (status === 'success') {
      addNotification({ status: 'success', message: t('database.rowsImportedInto', { rows: localeString(response), table }, response) });
      closeModal();
   }
   else if (!cancelled)
      addNotification({ status: 'error', message: String(response) });
};

const stopImport = () => {
   if (importTaskId.value) tasksStore.cancel(importTaskId.value);
};

const closeModal = () => {
   emit('hide');
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape')
      closeModal();
};

/** Focuses the first text input of the grid (not a select: it would open its list) */
const focusFirstField = () => {
   const dialog = trapRef.value as HTMLElement;
   if (!dialog) return;
   const controls = [...dialog.querySelectorAll<HTMLElement>('.insert-rows__value input.form-input')];
   controls.find(el => !(el as HTMLInputElement).disabled && el.tabIndex >= 0 && el.offsetParent !== null)?.focus();
};

onMounted(() => {
   window.addEventListener('keydown', onKey);
   setTimeout(focusFirstField, 50);
   if (props.file) setFile(props.file);
});

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
   clearTimeout(previewTimer);
});
</script>

<style lang="scss" scoped>
.insert-rows {
  max-width: 820px;

  .modal-body {
    max-height: 65vh;
  }

  &__table {
    color: var(--primary-color);
    text-transform: none;
  }

  &__toolbar {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem 0;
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
    .insert-rows__option {
      width: 6.5rem;
      min-width: 0;

      &--wide {
        width: 10rem;
      }
    }
  }

  &__grid {
    table-layout: fixed;

    :deep(th),
    :deep(td) {
      padding: 0.25rem 0.4rem;
      vertical-align: middle;
      border-bottom: 1px solid var(--divider);
    }

    thead th:nth-child(1) {
      width: 10rem;
    }

    thead th:nth-child(2) {
      width: 7.5rem;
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

    :deep(.insert-rows__column) {
      text-align: left;
      font-weight: normal;
    }

    :deep(.insert-rows__name) {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: var(--editor-font-family);
    }

    :deep(.insert-rows__required) {
      color: var(--error);
      margin-left: 0.1rem;
    }

    :deep(.insert-rows__type) {
      display: flex;
      align-items: center;
      gap: 0.2rem;
      font-size: 0.6rem;
      font-family: var(--editor-font-family);
      color: var(--text-muted);
    }

    :deep(.insert-rows__badge) {
      padding: 0 0.2rem;
      border-radius: var(--radius);
      background: var(--bg-hover-strong);
      font-size: 0.5rem;
      line-height: 0.8rem;
    }

    :deep(.insert-rows__hint) {
      font-family: var(--editor-font-family);
      font-style: italic;
      color: var(--text-muted);
    }

    :deep(.insert-rows__dimmed .insert-rows__column) {
      opacity: 0.6;
    }

    :deep(.insert-rows__group) {
      color: var(--text-muted);
    }

    :deep(.insert-rows__params) {
      display: flex;
      gap: 0.3rem;
      margin-top: 0.2rem;
    }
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

  &__warning-icon {
    flex-shrink: 0;
  }

  &__count {
    width: 5rem;
  }

  &__file {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;
    max-width: 16rem;
    padding: 0 0.2rem 0 0.4rem;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius);
    line-height: 1.6rem;
  }

  &__file-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.8rem;
    padding: 0 0 0.4rem;
    min-width: 0;
  }

  &__file-error {
    color: var(--error);
  }

  &__ignored {
    color: var(--text-muted);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  &__progress {
    color: var(--text-muted);
  }

  &__preview {
    padding: 0.4rem 0;
  }

  &__preview-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  &__preview-header {
    min-height: 1.8rem;

    // Plain text buttons: no border or background in any state, so hovering doesn't change the height
    .btn,
    .btn:hover,
    .btn:focus,
    .btn:active {
      border: 0;
      background: transparent;
      box-shadow: none;
    }
  }

  &__preview-toggle {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    padding-left: 0;
    color: var(--text);
  }

  &__preview-error {
    color: var(--error);
    padding: 0.3rem 0;
    white-space: pre-wrap;
  }
}
</style>

<style lang="scss">
/* Buttons of the dialog keep the focus after a click: no ring for mouse users (DESIGN.md, accessibility) */
:root[data-input-modality="pointer"] .insert-rows .btn:focus {
  box-shadow: none;
}
</style>
