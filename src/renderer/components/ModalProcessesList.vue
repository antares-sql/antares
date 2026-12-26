<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <ModalProcessesListContext
            v-if="isContext"
            :context-event="contextEvent"
            :selected-row="selectedRow"
            :selected-cell="selectedCell"
            @copy-cell="copyCell"
            @copy-row="copyRow"
            @kill-process="killProcess"
            @close-context="closeContext"
         />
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
                        icon-name="chip"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.processesList') }}: {{ connectionName }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="processes-toolbar py-2 px-4">
               <div class="workspace-query-buttons">
                  <div class="dropdown pr-1">
                     <div class="btn-group">
                        <button
                           class="btn btn-dark btn-sm mr-0 pr-1 d-flex"
                           :class="{'loading':isQuering}"
                           :title="`${t('general.refresh')}`"
                           @click="getProcessesList"
                        >
                           <BaseIcon
                              v-if="!+autorefreshTimer"
                              icon-name="refresh"
                              :size="24"
                           />
                           <BaseIcon
                              v-else
                              icon-name="history"
                              flip="horizontal"
                              class="mr-1"
                              :size="24"
                           />
                        </button>
                        <div
                           class="btn btn-dark btn-sm dropdown-toggle pl-0 pr-0"
                           role="button"
                           tabindex="0"
                           aria-haspopup="true"
                           :aria-label="t('general.autoRefresh')"
                        >
                           <BaseIcon icon-name="caret-down" :size="24" />
                        </div>
                        <div class="menu px-3">
                           <span>{{ t('general.autoRefresh') }}: <b>{{ +autorefreshTimer ? `${autorefreshTimer}s` : 'OFF' }}</b></span>
                           <input
                              v-model="autorefreshTimer"
                              class="slider no-border"
                              :aria-label="t('general.autoRefresh')"
                              type="range"
                              min="0"
                              max="15"
                              step="0.5"
                              @change="setRefreshInterval"
                           >
                        </div>
                     </div>
                  </div>
                  <div class="dropdown table-dropdown">
                     <button
                        :disabled="isQuering"
                        class="btn btn-dark btn-sm dropdown-toggle d-flex mr-0 pr-0"
                        tabindex="0"
                     >
                        <BaseIcon icon-name="file+up" :size="24" />
                        <span>{{ t('database.export') }}</span>
                        <BaseIcon icon-name="caret-down" :size="24" />
                     </button>
                     <ul class="menu text-left">
                        <li class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              @click="downloadTable('json')"
                           >JSON</a>
                        </li>
                        <li class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              @click="downloadTable('csv')"
                           >CSV</a>
                        </li>
                     </ul>
                  </div>
                  <div class="has-icon-right processes-search ml-2">
                     <input
                        v-model="searchTerm"
                        class="form-input input-sm"
                        type="text"
                        :aria-label="t('database.searchProcesses')"
                        :placeholder="t('database.searchProcesses')"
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
                  <div v-if="results.length">
                     {{ t('database.processes') }}: <b>{{ filteredResults.length < results.length ? `${localeString(filteredResults.length)} / ` : '' }}{{ localeString(results.length) }}</b>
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
                     :aria-label="t('database.processesList')"
                  >
                     <div class="thead" role="rowgroup">
                        <div class="tr" role="row">
                           <div
                              v-for="(field, index) in fields"
                              :key="field"
                              class="th c-hand"
                              role="columnheader"
                              :title="field"
                              :aria-sort="currentSort === field ? (currentSortDir === 'asc' ? 'ascending' : 'descending') : null"
                           >
                              <div
                                 class="column-resizable"
                                 :style="{ width: columnWidths[index] ? `${columnWidths[index]}px` : undefined }"
                              >
                                 <div
                                    v-button
                                    class="table-column-title"
                                    @click="sort(field)"
                                    @contextmenu.prevent="headerContext = { event: $event, index }"
                                 >
                                    <span class="table-column-name">{{ field.toUpperCase() }}</span>
                                    <BaseIcon
                                       :icon-name="currentSort !== field ? 'minus' : currentSortDir === 'asc' ? 'sort-asc' : 'sort-desc'"
                                       :size="18"
                                       class="sort-icon"
                                       :class="currentSort === field ? 'ml-1' : 'd-invisible'"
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
                        :items="sortedResults"
                        :item-height="22"
                        class="tbody"
                        :visible-height="resultsSize"
                        :scroll-element="scrollElement"
                     >
                        <template #default="{ items }">
                           <ModalProcessesListRow
                              v-for="row in items"
                              :key="row.id"
                              :row="row"
                              @select-row="selectRow(row.id)"
                              @contextmenu="contextMenu"
                              @stop-refresh="stopRefresh"
                           />
                        </template>
                     </BaseVirtualScroll>
                  </div>
               </div>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { ConnectionParams } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';
import { Component, computed, onBeforeUnmount, onMounted, onUpdated, Prop, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseColumnResizer from '@/components/BaseColumnResizer.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseVirtualScroll from '@/components/BaseVirtualScroll.vue';
import ModalProcessesListContext from '@/components/ModalProcessesListContext.vue';
import ModalProcessesListRow from '@/components/ModalProcessesListRow.vue';
import HeaderContext from '@/components/WorkspaceTabQueryTableHeaderContext.vue';
import { useColumnWidths } from '@/composables/useColumnWidths';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Schema from '@/ipc-api/Schema';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { copyText } from '@/libs/copyText';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';

import { exportRows } from '../libs/exportRows';

const { t } = useI18n();
const { cutText, localeString } = useFilters();

const { addNotification } = useNotificationsStore();
const { getConnectionName } = useConnectionsStore();
const settingsStore = useSettingsStore();

// Opened with the mouse: no autofocus on the toolbar buttons (Spectre highlights a focused .btn)
const { trapRef } = useFocusTrap({ disableAutofocus: !isKeyboardModality() });

const props = defineProps({
   connection: Object as Prop<ConnectionParams>
});

const emit = defineEmits(['close']);

const tableWrapper: Ref<HTMLDivElement> = ref(null);
const table: Ref<HTMLDivElement> = ref(null);
const resultTable: Ref<Component & {updateWindow: () => void}> = ref(null);
const resultsSize = ref(1000);
const isQuering = ref(false);
const isContext = ref(false);
const autorefreshTimer = ref(0);
const refreshInterval: Ref<NodeJS.Timeout> = ref(null);
const contextEvent = ref(null);
const selectedCell = ref(null);
const selectedRow: Ref<number> = ref(null);
const results = ref([]);
const fields = ref([]);
const currentSort = ref('');
const currentSortDir = ref('asc');
const scrollElement = ref(null);
const searchTerm = ref('');
const headerContext: Ref<{ event: MouseEvent; index: number }> = ref(null);

const connectionName = computed(() => getConnectionName(props.connection.uid));

/** Processes with a field containing the search term (case insensitive) */
const filteredResults = computed(() => {
   const term = searchTerm.value.trim().toLowerCase();
   if (!term) return results.value;

   return results.value.filter(row => Object.values(row).some(value =>
      value !== null && value !== undefined && String(value).toLowerCase().includes(term)
   ));
});

const sortedResults = computed(() => {
   if (currentSort.value) {
      return [...filteredResults.value].sort((a, b) => {
         let modifier = 1;
         const valA = typeof a[currentSort.value] === 'string' ? a[currentSort.value].toLowerCase() : a[currentSort.value];
         const valB = typeof b[currentSort.value] === 'string' ? b[currentSort.value].toLowerCase() : b[currentSort.value];
         if (currentSortDir.value === 'desc') modifier = -1;
         if (valA < valB) return -1 * modifier;
         if (valA > valB) return 1 * modifier;
         return 0;
      });
   }
   else
      return filteredResults.value;
});

const getProcessesList = async () => {
   isQuering.value = true;

   try { // Table data
      const { status, response } = await Schema.getProcesses(props.connection.uid);

      if (status === 'success') {
         fitNewResults();
         results.value = response;
         fields.value = response.length ? Object.keys(response[0]) : [];
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isQuering.value = false;
};

const setRefreshInterval = () => {
   clearRefresh();

   if (+autorefreshTimer.value) {
      refreshInterval.value = setInterval(() => {
         if (!isQuering.value)
            getProcessesList();
      }, autorefreshTimer.value * 1000);
   }
};

const clearRefresh = () => {
   if (refreshInterval.value)
      clearInterval(refreshInterval.value);
};

const { columnWidths, isLastAutomatic, setColumnWidth, fitColumn, fitNewResults } = useColumnWidths({
   table,
   wrapper: tableWrapper,
   columns: fields,
   rows: sortedResults,
   columnId: field => field,
   cellReader: field => row => row[field] === null ? 'NULL' : String(cutText(row[field], 250) ?? '')
});

const resizeResults = () => {
   if (resultTable.value) {
      const el = tableWrapper.value.parentElement;

      if (el) {
         const size = el.offsetHeight;
         resultsSize.value = size;
      }
      resultTable.value.updateWindow();
   }
};

const refreshScroller = () => resizeResults();

const sort = (field: string) => {
   if (field === currentSort.value) {
      if (currentSortDir.value === 'asc')
         currentSortDir.value = 'desc';
      else
         resetSort();
   }
   else {
      currentSortDir.value = 'asc';
      currentSort.value = field;
   }
};

const resetSort = () => {
   currentSort.value = '';
   currentSortDir.value = 'asc';
};

const stopRefresh = () => {
   autorefreshTimer.value = 0;
   clearRefresh();
};

const selectRow = (row: number) => {
   selectedRow.value = Number(row);
};

const contextMenu = (event: MouseEvent, cell: { id: number; field: string }) => {
   if ((event.target as HTMLElement).localName === 'input') return;
   stopRefresh();

   selectedCell.value = cell;
   selectedRow.value = Number(cell.id);
   contextEvent.value = event;
   isContext.value = true;
};

const killProcess = async () => {
   try { // Table data
      const { status, response } = await Schema.killProcess({ uid: props.connection.uid, pid: selectedRow.value });

      if (status === 'success')
         getProcessesList();
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }
};

const closeContext = () => {
   isContext.value = false;
};

const copyCell = () => {
   const row = results.value.find(row => Number(row.id) === selectedRow.value);
   const valueToCopy = row[selectedCell.value.field];
   copyText(valueToCopy);
};

const copyRow = () => {
   const row = results.value.find(row => Number(row.id) === selectedRow.value);
   const rowToCopy = JSON.parse(JSON.stringify(row));
   copyText(JSON.stringify(rowToCopy));
};

const closeModal = () => emit('close');

const downloadTable = (format: 'csv' | 'json') => {
   if (!sortedResults.value) return;
   exportRows({
      type: format,
      content: sortedResults.value,
      table: 'processes',
      csvOptions: settingsStore.csvOptions
   });
};

/**
 * Escape closes the modal; the context menu and the process info dialog opened over it close first
 * (they handle their own Escape). Other keys go on to the focus trap, v-button and the context menu.
 */
const onKey = (e: KeyboardEvent) => {
   if (e.key !== 'Escape' || headerContext.value || isContext.value) return;
   const active = document.activeElement;
   if (active && !trapRef.value?.contains(active) && active.closest('[aria-modal="true"]')) return;
   e.stopPropagation();
   closeModal();
};

ipcRenderer.on('run-or-reload', getProcessesList);

window.addEventListener('keydown', onKey);

onMounted(() => {
   getProcessesList();
   window.addEventListener('resize', resizeResults);
});

onUpdated(() => {
   if (table.value)
      refreshScroller();
   if (tableWrapper.value)
      scrollElement.value = tableWrapper.value;
});

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
   window.removeEventListener('resize', resizeResults);
   clearInterval(refreshInterval.value);

   ipcRenderer.removeListener('run-or-reload', getProcessesList);
});

defineExpose({ refreshScroller });
</script>

<style lang="scss" scoped>
.vscroll {
  height: 1000px;
  overflow: auto;
  overflow-anchor: none;
}

.result-tabs {
  background: transparent !important;
  margin: 0;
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

.processes-search {
  width: 250px;
}

.processes-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;

  .workspace-query-buttons {
    display: flex;
    align-items: center;

    > .dropdown {
      display: flex;
    }
  }
}
</style>
