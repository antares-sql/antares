<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <BaseContextMenu
            v-if="contextEvent"
            :context-event="contextEvent"
            @close-context="closeContext"
         >
            <div class="context-element" @click="copyField('name')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="copy"
                     class="mt-1 mr-1"
                     :size="18"
                  /> {{ t('general.copyName') }}
               </span>
            </div>
            <div class="context-element" @click="copyField('value')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="copy"
                     class="mt-1 mr-1"
                     :size="18"
                  /> {{ t('general.copy') }} {{ t('general.value').toLowerCase() }}
               </span>
            </div>
            <div class="context-element" @click="copyRow">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mt-1 mr-1"
                     :size="18"
                  /> {{ t('general.copy') }} {{ t('database.row', 1).toLowerCase() }}
               </span>
            </div>
         </BaseContextMenu>
         <HeaderContext
            v-if="headerContext"
            :context-event="headerContext.event"
            :can-choose-columns="false"
            :can-hide="false"
            :has-hidden="false"
            @action="fitColumn(headerContext.index)"
            @close-context="headerContext = null"
         />
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container p-0 pb-4">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="shapes"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.variables') }}: {{ connectionName }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="variables-toolbar py-2 px-4">
               <div class="d-flex">
                  <button
                     class="btn btn-dark btn-sm mr-2 d-flex"
                     :class="{'loading': isLoading}"
                     :title="`${t('general.refresh')} (F5)`"
                     @click="getVariables"
                  >
                     <BaseIcon icon-name="refresh" :size="24" />
                  </button>
                  <div class="has-icon-right variables-search">
                     <input
                        v-model="searchTerm"
                        class="form-input input-sm"
                        type="text"
                        :aria-label="t('database.searchVariables')"
                        :placeholder="t('database.searchVariables')"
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
               </div>
               <div class="workspace-query-info" aria-live="polite">
                  <div v-if="rows.length">
                     {{ t('database.variables') }}: <b>{{ filteredRows.length < rows.length ? `${localeString(filteredRows.length)} / ` : '' }}{{ localeString(rows.length) }}</b>
                  </div>
               </div>
            </div>
            <div class="modal-body py-0 workspace-query-results">
               <div
                  ref="tableWrapper"
                  class="vscroll"
                  :style="{'height': resultsSize+'px'}"
               >
                  <div
                     ref="table"
                     class="table table-hover data-grid"
                     :class="{ 'fill-last': isLastAutomatic }"
                     role="table"
                     :aria-label="t('database.variables')"
                     :aria-rowcount="sortedRows.length + 1"
                  >
                     <div class="thead" role="rowgroup">
                        <div class="tr" role="row">
                           <div
                              v-for="(column, index) in columns"
                              :key="column"
                              class="th c-hand"
                              role="columnheader"
                              :title="columnLabel(column)"
                              :aria-sort="currentSort === column ? (currentSortDir === 'asc' ? 'ascending' : 'descending') : null"
                           >
                              <div
                                 class="column-resizable"
                                 :style="{ width: columnWidths[index] ? `${columnWidths[index]}px` : undefined }"
                              >
                                 <div
                                    v-button
                                    class="table-column-title"
                                    @click="sort(column)"
                                    @contextmenu.prevent="headerContext = { event: $event, index }"
                                 >
                                    <span class="table-column-name">{{ columnLabel(column).toUpperCase() }}</span>
                                    <BaseIcon
                                       :icon-name="currentSort !== column ? 'minus' : currentSortDir === 'asc' ? 'sort-asc' : 'sort-desc'"
                                       :size="18"
                                       class="sort-icon"
                                       :class="currentSort === column ? 'ml-1' : 'd-invisible'"
                                    />
                                 </div>
                              </div>
                              <BaseColumnResizer
                                 @resize="setColumnWidth(index, $event)"
                                 @fit="fitColumn(index)"
                              />
                           </div>
                        </div>
                     </div>
                     <BaseVirtualScroll
                        ref="resultTable"
                        :items="sortedRows"
                        :item-height="22"
                        class="tbody"
                        :visible-height="resultsSize"
                        :scroll-element="scrollElement"
                     >
                        <template #default="{ items }">
                           <div
                              v-for="row in items"
                              :key="row.name"
                              class="tr variable-row"
                              :class="{'selected': selectedName === row.name}"
                              role="row"
                              tabindex="0"
                              @click="selectedName = row.name"
                              @focusin="selectedName = row.name"
                              @contextmenu.prevent="openContext($event, row)"
                           >
                              <div
                                 v-for="column in columns"
                                 :key="column"
                                 class="td p-0"
                                 role="cell"
                                 :title="cellTitle(row, column)"
                              >
                                 <template v-if="typeof row[column] === 'boolean'">
                                    <BaseIcon
                                       v-if="row[column]"
                                       icon-name="check"
                                       :size="16"
                                       :aria-label="columnLabel(column)"
                                    />
                                 </template>
                                 <span
                                    v-else
                                    class="cell-content"
                                    :class="`type-${valueType(row[column])}`"
                                 >{{ row[column] }}</span>
                              </div>
                           </div>
                        </template>
                     </BaseVirtualScroll>
                  </div>
                  <div v-if="!isLoading && !sortedRows.length" class="empty p-4">
                     <p class="empty-title h6">
                        {{ t('database.noResultsPresent') }}
                     </p>
                  </div>
               </div>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { ConnectionParams, ServerVariable } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';
import { Component, computed, onBeforeUnmount, onMounted, onUpdated, Prop, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseColumnResizer from '@/components/BaseColumnResizer.vue';
import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseVirtualScroll from '@/components/BaseVirtualScroll.vue';
import HeaderContext from '@/components/WorkspaceTabQueryTableHeaderContext.vue';
import { useColumnWidths } from '@/composables/useColumnWidths';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Schema from '@/ipc-api/Schema';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { copyText } from '@/libs/copyText';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';

type Column = keyof ServerVariable;

const { t } = useI18n();
const { localeString } = useFilters();
const { addNotification } = useNotificationsStore();
const { getConnectionName } = useConnectionsStore();
// Opened with the mouse: no autofocus on the toolbar buttons (Spectre highlights a focused .btn)
const { trapRef } = useFocusTrap({ disableAutofocus: !isKeyboardModality() });

const props = defineProps({
   connection: Object as Prop<ConnectionParams>
});

const emit = defineEmits(['close']);

const tableWrapper: Ref<HTMLDivElement> = ref(null);
const table: Ref<HTMLDivElement> = ref(null);
const resultTable: Ref<Component & { updateWindow: () => void }> = ref(null);
const scrollElement = ref(null);
const resultsSize = ref(1000);
const isLoading = ref(false);
const columns: Ref<Column[]> = ref([]);
const rows: Ref<ServerVariable[]> = ref([]);
const searchTerm = ref('');
const headerContext: Ref<{ event: MouseEvent; index: number }> = ref(null);
const currentSort: Ref<Column | ''> = ref('');
const currentSortDir = ref('asc');
const selectedName = ref('');
const contextEvent: Ref<MouseEvent> = ref(null);
const contextRow: Ref<ServerVariable> = ref(null);

const connectionName = computed(() => getConnectionName(props.connection.uid));

const columnLabels: Record<Column, () => string> = {
   name: () => t('general.name'),
   value: () => t('general.value'),
   sessionValue: () => t('database.variableSession'),
   defaultValue: () => t('database.variableDefault'),
   unit: () => t('database.variableUnit'),
   category: () => t('database.variableCategory'),
   description: () => t('database.variableDescription'),
   source: () => t('database.variableSource'),
   restartRequired: () => t('database.variableRestart'),
   min: () => t('database.variableMin'),
   max: () => t('database.variableMax'),
   dynamic: () => t('database.variableDynamic')
};

const columnLabel = (column: Column) => columnLabels[column]?.() ?? column;

/** Fields the search looks into */
const searchFields: Column[] = ['name', 'value', 'sessionValue', 'description', 'category'];

const filteredRows = computed(() => {
   const term = searchTerm.value.trim().toLowerCase();
   if (!term) return rows.value;

   return rows.value.filter(row => searchFields.some(field => {
      const value = row[field];
      return typeof value === 'string' && value.toLowerCase().includes(term);
   }));
});

const sortedRows = computed(() => {
   const column = currentSort.value;
   if (!column) return filteredRows.value;

   const modifier = currentSortDir.value === 'desc' ? -1 : 1;
   return [...filteredRows.value].sort((a, b) => {
      const valA = a[column] ?? '';
      const valB = b[column] ?? '';
      if (typeof valA === 'boolean' || typeof valB === 'boolean')
         return (Number(valA || 0) - Number(valB || 0)) * modifier;
      return String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' }) * modifier;
   });
});

/** Color class of a value, like the results grid: settings are text, so the type is guessed from it */
const valueType = (value: string) => {
   if (/^-?\d+(\.\d+)?$/.test(value)) return 'int';
   if (/^(on|off|true|false|yes|no)$/i.test(value)) return 'bool';
   return 'varchar';
};

const cellTitle = (row: ServerVariable, column: Column) => {
   const value = row[column];
   if (value === undefined) return undefined;
   if (typeof value === 'boolean') return value ? columnLabel(column) : undefined;
   return value;
};

const getVariables = async () => {
   isLoading.value = true;

   try {
      const { status, response } = await Schema.getVariables(props.connection.uid);

      if (status === 'success') {
         fitNewResults();
         columns.value = response.columns;
         rows.value = response.rows;
      }
      else
         addNotification({ status: 'error', message: String(response) });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isLoading.value = false;
};

const sort = (column: Column) => {
   if (column === currentSort.value) {
      if (currentSortDir.value === 'asc')
         currentSortDir.value = 'desc';
      else {
         currentSort.value = '';
         currentSortDir.value = 'asc';
      }
   }
   else {
      currentSortDir.value = 'asc';
      currentSort.value = column;
   }
};

const openContext = (event: MouseEvent, row: ServerVariable) => {
   selectedName.value = row.name;
   contextRow.value = row;
   contextEvent.value = event;
};

const closeContext = () => {
   contextEvent.value = null;
};

const copyField = (field: 'name' | 'value') => {
   if (contextRow.value) copyText(contextRow.value[field]);
};

const copyRow = () => {
   if (contextRow.value) copyText(JSON.stringify(contextRow.value));
};

const { columnWidths, isLastAutomatic, setColumnWidth, fitColumn, fitNewResults } = useColumnWidths({
   table,
   wrapper: tableWrapper,
   columns,
   rows: sortedRows,
   columnId: column => column,
   // Flags are drawn as an icon, narrower than any title
   cellReader: column => row => typeof row[column] === 'boolean' ? '' : String(row[column] ?? ''),
   maxAutoWidth: 400
});

const resizeResults = () => {
   if (resultTable.value) {
      const el = tableWrapper.value.parentElement;
      if (el) resultsSize.value = el.offsetHeight;
      resultTable.value.updateWindow();
   }
};

const closeModal = () => emit('close');

/** Escape closes the modal; with the context menu open it closes the menu first (BaseContextMenu handles it) */
const onKey = (e: KeyboardEvent) => {
   if (e.key !== 'Escape' || headerContext.value || contextEvent.value) return;
   e.stopPropagation();
   closeModal();
};

ipcRenderer.on('run-or-reload', getVariables);

window.addEventListener('keydown', onKey);

onMounted(() => {
   getVariables();
   window.addEventListener('resize', resizeResults);
});

onUpdated(() => {
   if (table.value)
      resizeResults();
   if (tableWrapper.value)
      scrollElement.value = tableWrapper.value;
});

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
   window.removeEventListener('resize', resizeResults);
   ipcRenderer.removeListener('run-or-reload', getVariables);
});
</script>

<style lang="scss" scoped>
.vscroll {
  height: 1000px;
  overflow: auto;
  overflow-anchor: none;
}

.cell-content {
  display: block;
  padding: 0 0.2rem;
  min-height: 0.8rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}

.modal {
  align-items: flex-start;

  .modal-container {
    max-width: 75vw;
    margin-top: 10vh;

    .modal-body {
      height: 80vh;
    }
  }
}

.variables-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.variables-search {
  width: 300px;
}
</style>
