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
                     <div v-else class="insert-rows__preview-table">
                        <table class="table">
                           <thead>
                              <tr>
                                 <th v-for="field in fields" :key="field.name">
                                    {{ field.name }}
                                 </th>
                              </tr>
                           </thead>
                           <tbody>
                              <tr v-for="(row, i) in previewRows" :key="i">
                                 <td
                                    v-for="field in fields"
                                    :key="field.name"
                                    :class="{ 'insert-rows__hint': !(field.name in row) || row[field.name] === null }"
                                    :title="previewCell(field, row)"
                                 >
                                    {{ previewCell(field, row) }}
                                 </td>
                              </tr>
                           </tbody>
                        </table>
                     </div>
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
               <span class="insert-rows__spacer" />
               <label class="insert-rows__field">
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
                  class="btn btn-primary"
                  :class="{ 'loading': isInserting }"
                  :disabled="!!blocking"
                  @click.stop="insertRows"
               >
                  {{ t('database.insertNRows', { n: nInserts }, nInserts) }}
               </button>
               <button class="btn btn-link" @click.stop="closeModal">
                  {{ t('general.cancel') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { BLOB, LONG_TEXT, STRUCTURED_TEXT, TEXT } from 'common/fieldTypes';
import { TableField, TableForeign } from 'common/interfaces/antares';
import { fakerLocales } from 'common/libs/fakerLocales';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, onMounted, Prop, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import InsertRowsColumn from '@/components/InsertRowsColumn.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Tables from '@/ipc-api/Tables';
import { autofillStates, blockingReason, buildInsertRow, ColumnState, defaultHint, initialStates } from '@/libs/insertRows';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: [String, Number],
   schema: String,
   table: String,
   fields: Array as Prop<TableField[]>,
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   rowToDuplicate: Object as Prop<any>,
   keyUsage: Array as Prop<TableForeign[]>
});

const emit = defineEmits(['reload', 'hide']);

const { addNotification } = useNotificationsStore();
const { getSelected: selectedWorkspace } = storeToRefs(useWorkspacesStore());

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
   states.value = autofillStates(props.fields, states.value, props.keyUsage.map(key => key.field));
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
      const { status, response } = await Tables.generateTableFakeRows(rowParams());
      previewError.value = status === 'success' ? '' : String(response);
      previewRows.value = status === 'success' ? response : [];
   }
   catch (err) {
      previewError.value = err.message;
   }
   isPreviewLoading.value = false;
};

const togglePreview = async () => {
   isPreviewOpen.value = !isPreviewOpen.value;
   if (!isPreviewOpen.value) return;
   await loadPreview();
   previewRef.value?.scrollIntoView({ block: 'nearest' });
};

/** A preview cell: the generated value, or what the database will put in a column left out of the INSERT */
const previewCell = (field: TableField, row: Record<string, string | null>) => {
   if (!(field.name in row)) return defaultHint(field) || '—';
   return row[field.name] ?? 'NULL';
};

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

  &__count {
    width: 5rem;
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

  &__preview-table {
    overflow-x: auto;
    border: 1px solid var(--divider);
    border-radius: var(--radius);

    .table {
      width: auto;
      min-width: 100%;
    }

    th,
    td {
      max-width: 14rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 0.2rem 0.5rem;
      border-bottom: 1px solid var(--divider);
      font-family: var(--editor-font-family);
      font-size: 0.65rem;
    }

    th {
      color: var(--text-muted);
      font-weight: 500;
    }

    tbody tr:last-child td {
      border-bottom: 0;
    }
  }

  &__preview-table .insert-rows__hint {
    font-style: italic;
    color: var(--text-muted);
  }
}
</style>

<style lang="scss">
/* Buttons of the dialog keep the focus after a click: no ring for mouse users (DESIGN.md, accessibility) */
:root[data-input-modality="pointer"] .insert-rows .btn:focus {
  box-shadow: none;
}
</style>
