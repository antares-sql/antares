<template>
   <div v-show="isVisible" class="workspace-query-tab column col-12 columns col-gapless no-outline p-0">
      <div class="workspace-query-runner column col-12">
         <BaseToolbar class="workspace-query-runner-footer">
            <div class="workspace-query-buttons">
               <div class="dropdown p-vcentered">
                  <div class="btn-group">
                     <button
                        class="btn btn-dark btn-sm mr-0 pr-1 p-vcentered"
                        :class="{'loading':isQuering}"
                        :title="`${t('general.refresh')}`"
                        @click="guardEdits(reloadTable)"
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
                           :size="24"
                        />
                     </button>
                     <div
                        class="btn btn-dark btn-sm dropdown-toggle pl-0 pr-0 mr-0 p-vcentered"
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
                           max="30"
                           step="1"
                           @change="setRefreshInterval"
                        >
                     </div>
                  </div>
               </div>
               <div class="divider-vert py-3" />
               <BaseToolbarOverflow>
                  <button
                     class="btn btn-sm workspace-table-filter-toggle"
                     data-filter-toggle
                     :title="t('general.filter')"
                     :disabled="isQuering && !isFilterOpen"
                     :class="{'btn-primary': isFilterOpen, 'btn-dark': !isFilterOpen}"
                     aria-haspopup="dialog"
                     :aria-expanded="isFilterOpen"
                     :aria-controls="filterPopoverId"
                     @click="toggleFilterPopover()"
                  >
                     <BaseIcon
                        icon-name="search"
                        class="mr-1"
                        :size="24"
                     />
                     <span>{{ t('general.filter') }}</span>
                     <template v-if="activeFilters">
                        <span class="workspace-table-filter-badge" aria-hidden="true">{{ activeFilters }}</span>
                        <span class="text-assistive">{{ t('database.activeFiltersCount', { n: activeFilters }, activeFilters) }}</span>
                     </template>
                  </button>
                  <button
                     class="btn btn-sm workspace-table-filter-toggle"
                     :title="t('database.columnsVisibility')"
                     :disabled="(isQuering && !isColumnsOpen) || !knownFields.length"
                     :class="{'btn-primary': isColumnsOpen, 'btn-dark': !isColumnsOpen}"
                     aria-haspopup="dialog"
                     :aria-expanded="isColumnsOpen"
                     :aria-controls="columnsPopoverId"
                     @click="toggleColumnsPopover()"
                  >
                     <BaseIcon
                        icon-name="table+eye"
                        class="mr-1"
                        :size="24"
                     />
                     <span>{{ t('database.columns') }}</span>
                     <template v-if="hiddenColumns.length">
                        <span class="workspace-table-filter-badge" aria-hidden="true">{{ hiddenColumns.length }}</span>
                        <span class="text-assistive">{{ t('database.hiddenColumnsCount', { n: hiddenColumns.length }, hiddenColumns.length) }}</span>
                     </template>
                  </button>
                  <button
                     class="btn btn-dark btn-sm"
                     :disabled="isQuering"
                     :title="t('database.openAsQueryHint')"
                     @click="openAsQuery"
                  >
                     <BaseIcon
                        icon-name="open-external"
                        class="mr-1"
                        :size="24"
                     />
                     <span>{{ t('database.openAsQuery') }}</span>
                  </button>
                  <!-- In use by a background task: greyed with the reason, not disabled (a disabled button gets no hover) -->
                  <button
                     v-if="isTable && !connection.readonly && !isReadOnlySchema"
                     v-tooltip="{ content: rowsBusy, disabled: !rowsBusy }"
                     class="btn btn-dark btn-sm"
                     :class="{ 'is-busy': rowsBusy }"
                     :disabled="isQuering"
                     :aria-disabled="rowsBusy ? 'true' : undefined"
                     :aria-description="rowsBusy || undefined"
                     :title="rowsBusy ? undefined : t('database.insertRow', 2)"
                     @click="showFakerModal()"
                  >
                     <BaseIcon
                        icon-name="list+plus"
                        class="mr-1"
                        :size="24"
                     />
                     <span>{{ t('database.insertRow', 2) }}</span>
                  </button>
               </BaseToolbarOverflow>
            </div>
            <div class="workspace-query-info">
               <div class="d-flex" :title="t('database.schema')">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="database"
                     :size="18"
                  /><b>{{ schema }}</b>
               </div>
               <button
                  v-if="!isReadOnlySchema"
                  class="btn btn-dark btn-sm mr-0 ml-2"
                  :disabled="isQuering"
                  :title="isTable ? t('database.editTable') : t('database.editView')"
                  @click="openTableSettingTab()"
               >
                  <BaseIcon icon-name="pencil" :size="24" />
               </button>
            </div>
         </BaseToolbar>
      </div>
      <WorkspaceTabTableFilterChips
         v-if="activeFilters || appliedFilters.rows.length"
         :filters="appliedFilters"
         :disabled="isQuering"
         @edit="editFilter"
         @toggle="toggleFilter"
         @remove="removeFilter"
         @clear="clearFilters"
      />
      <div ref="popoverAnchor" class="workspace-table-filters-anchor column col-12">
         <WorkspaceTabTableFilters
            v-if="isFilterOpen"
            :id="filterPopoverId"
            ref="filterPopover"
            v-model="draftFilters"
            :fields="knownFields"
            :is-quering="isQuering"
            :conn-client="connection.client"
            :workspace="workspace"
            :schema="schema"
            :focus-row="focusFilterRow"
            @apply="applyDraftFilters"
            @close="closeFilterPopover"
         />
         <WorkspaceTabTableColumns
            v-if="isColumnsOpen"
            :id="columnsPopoverId"
            ref="columnsPopover"
            v-model="hiddenColumns"
            :fields="knownFields"
            :left="columnsPopoverLeft"
            @close="closeColumnsPopover"
         />
      </div>
      <div class="workspace-query-results p-relative column col-12">
         <BaseLoader v-if="isQuering" />
         <WorkspaceTabResultsBar
            :disabled="isQuering"
            :parquet="!!customizations.parquetExport"
            :exporting="isExporting"
            :summary="!!customizations.dataSummary"
            @copy="copyTable"
            @export="downloadTable"
            @export-parquet="downloadTable('parquet')"
            @cancel-export="cancelExport"
            @summary="showSummary"
         >
            <div
               v-if="results.length"
               class="d-flex"
               :title="t('database.queryDuration')"
            >
               <BaseIcon
                  class="mr-1"
                  icon-name="hourglass"
                  :size="16"
               /> <b>{{ results[0].duration / 1000 }}s</b>
            </div>
            <div v-if="results.length && results[0].rows">
               {{ t('general.results') }}: <b>{{ localeString(results[0].rows.length) }}</b>
            </div>
            <WorkspaceTabTableTotal
               v-if="rowsTotal"
               :total="rowsTotal"
               :is-counting="isCounting"
               :is-cancelable="customizations.cancelQueries"
               :disabled="isQuering"
               @count="countAll(totalParams())"
               @cancel="cancelCount"
            />
            <div class="btn-group">
               <button
                  class="btn btn-dark btn-sm mr-0"
                  :disabled="isQuering || page === 1"
                  :title="t('application.previousResultsPage')"
                  @click="pageChange('prev')"
               >
                  <BaseIcon icon-name="skip-previous" :size="24" />
               </button>
               <div class="dropdown" :class="{'active': isPageMenu}">
                  <div v-button="t('general.pageNumber')" @click="openPageMenu">
                     <div class="btn btn-dark btn-sm mr-0 no-radius dropdown-toggle text-bold px-3">
                        {{ page }}
                     </div>
                     <div class="menu px-3">
                        <span>{{ t('general.pageNumber') }}</span>
                        <input
                           ref="pageSelect"
                           v-model="pageProxy"
                           type="number"
                           min="1"
                           class="form-input"
                           @blur="setPageNumber"
                        >
                     </div>
                  </div>
               </div>
               <button
                  class="btn btn-dark btn-sm mr-0"
                  :disabled="isQuering || (results.length && results[0].rows.length < limit)"
                  :title="t('application.nextResultsPage')"
                  @click="pageChange('next')"
               >
                  <BaseIcon icon-name="skip-next" :size="24" />
               </button>
            </div>
         </WorkspaceTabResultsBar>
         <WorkspaceTabQueryTable
            v-if="results"
            ref="queryTable"
            :results="results"
            :is-quering="isQuering"
            :page="page"
            :tab-uid="tabUid"
            :conn-uid="connection.uid"
            :is-visible="isVisible"
            :is-active="isActive"
            mode="table"
            :rows-name="table"
            :hidden-columns="hiddenColumns"
            :total="exportTotal"
            :element-type="elementType"
            @update-field="updateField"
            @update-rows="updateRows"
            @edits-change="onEditsChange"
            @delete-selected="deleteSelected"
            @duplicate-row="showFakerModal"
            @hard-sort="hardSort"
            @filter-by-value="filterByValue"
            @update:hidden-columns="hiddenColumns = $event"
            @export-all="exportAllRows"
         >
            <template #empty>
               <div v-if="!isQuering" class="empty">
                  <div class="empty-icon">
                     <BaseIcon icon-name="island" :size="56" />
                  </div>
                  <p class="h4 empty-subtitle">
                     {{ t('database.noResultsPresent') }}
                  </p>
               </div>
            </template>
         </WorkspaceTabQueryTable>
      </div>
      <ModalDataSummary
         v-if="summaryParams"
         :uid="connection.uid"
         :name="table"
         :params="summaryParams"
         @close="summaryParams = null"
      />
      <ModalInsertRows
         v-if="isFakerModal"
         :file="fakerFile"
         :fields="fields"
         :row-to-duplicate="rowToDuplicate"
         :key-usage="keyUsage"
         :tab-uid="tabUid"
         :schema="schema"
         :table="table"
         @hide="hideFakerModal"
         @reload="reloadTable"
      />
   </div>
</template>

<script setup lang="ts">
import { ConnectionParams } from 'common/interfaces/antares';
import { RowsSource } from 'common/interfaces/dataFiles';
import { DataSummaryParams } from 'common/interfaces/dataSummary';
import { TableFilterOperator, TableFilterState } from 'common/interfaces/tableApis';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onBeforeUnmount, Prop, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import BaseToolbarOverflow from '@/components/BaseToolbarOverflow.vue';
import ModalDataSummary from '@/components/ModalDataSummary.vue';
import ModalInsertRows from '@/components/ModalInsertRows.vue';
import WorkspaceTabQueryTable from '@/components/WorkspaceTabQueryTable.vue';
import WorkspaceTabResultsBar from '@/components/WorkspaceTabResultsBar.vue';
import WorkspaceTabTableColumns from '@/components/WorkspaceTabTableColumns.vue';
import WorkspaceTabTableFilterChips from '@/components/WorkspaceTabTableFilterChips.vue';
import WorkspaceTabTableFilters from '@/components/WorkspaceTabTableFilters.vue';
import WorkspaceTabTableTotal from '@/components/WorkspaceTabTableTotal.vue';
import { useAnchoredPopover } from '@/composables/useAnchoredPopover';
import { useBusyElements } from '@/composables/useBusyElements';
import { useFilters } from '@/composables/useFilters';
import { useOpenQuery } from '@/composables/useOpenQuery';
import { useResultTables } from '@/composables/useResultTables';
import { RowsExportFormat, RowsExportOptions, useRowsExport } from '@/composables/useRowsExport';
import { TotalParams, useTableTotal } from '@/composables/useTableTotal';
import Tables from '@/ipc-api/Tables';
import { ExportFormat } from '@/libs/exportRows';
import { activeFiltersCount, cloneFilterState, emptyFilterState, filterStateToWhere, newFilterRow } from '@/libs/tableFilters';
import { exportableTotal, shownTotal } from '@/libs/tableTotal';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';
import { onTaskEnded, useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { localeString } = useFilters();

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   connection: Object as Prop<ConnectionParams>,
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts, saving and breadcrumbs */
   isActive: Boolean,
   table: String,
   schema: String,
   elementType: String
});

const reloadTable = async () => {
   await nextTick();
   invalidateTotal();
   getTableData();
};

const {
   queryTable,
   isQuering,
   updateField,
   updateRows,
   guardEdits,
   deleteSelected
} = useResultTables(props.connection.uid, reloadTable);

const { addNotification } = useNotificationsStore();
const { busyReason } = useBusyElements();
/** A background task uses the table: rows can't be inserted now */
const rowsBusy = computed(() => busyReason({ uid: props.connection.uid, schema: props.schema, table: props.table }, 'edit-rows'));
const settingsStore = useSettingsStore();
const workspacesStore = useWorkspacesStore();

const { dataTabLimit: limit } = storeToRefs(settingsStore);

const { changeBreadcrumbs, getWorkspace, newTab, setUnsavedChanges, updateTabTableState } = workspacesStore;

/** Cells changed and not saved yet: reading the rows again would lose them */
const editsCount = ref(0);
const onEditsChange = (count: number) => {
   if (!!count !== !!editsCount.value) setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: !!count });
   editsCount.value = count;
};

const pageSelect: Ref<HTMLInputElement> = ref(null);
const isPageMenu = ref(false);
/** Filter editor popover */
const filterPopup = useAnchoredPopover('table-filters');
const { id: filterPopoverId, isOpen: isFilterOpen, popover: filterPopover } = filterPopup;
const focusFilterRow: Ref<number> = ref(null);
/** Column visibility popover, opened under its toggle */
const columnsPopup = useAnchoredPopover('table-columns');
const { id: columnsPopoverId, isOpen: isColumnsOpen, popover: columnsPopover } = columnsPopup;
const columnsPopoverLeft = ref(0);
const popoverAnchor: Ref<HTMLDivElement> = ref(null);
/** Names of the hidden columns */
const hiddenColumns: Ref<string[]> = ref([]);
/** Filters the data is filtered by (chips), and the draft edited in the popover */
const appliedFilters: Ref<TableFilterState> = ref(emptyFilterState());
const draftFilters: Ref<TableFilterState> = ref(emptyFilterState());
const results = ref([]);
/** Page of the rows shown: `page` changes before they are read */
const resultsPage = ref(1);
const lastTable = ref(null);
const isFakerModal = ref(false);
const autorefreshTimer = ref(0);
const refreshInterval = ref(null);
const sortParams = ref({} as { field: string; dir: 'asc' | 'desc'});
/** WHERE clauses of the applied filters */
const filters: Ref<string[]> = ref([]);
const page = ref(1);
const pageProxy = ref(1);
const { total, isCounting, update: updateTotal, countAll, cancel: cancelCount, invalidate: invalidateTotal, reset: resetTotal } = useTableTotal(props.connection.uid);
const totalParams = (): TotalParams => ({ schema: props.schema, table: props.table, isView: props.elementType === 'view', where: [...filters.value] });
const rowToDuplicate = ref(null);

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const customizations = computed(() => {
   return workspace.value.customizations;
});

const isTable = computed(() => {
   return props.elementType === 'table';
});

const fields = computed(() => {
   return results.value.length ? results.value[0].fields : [];
});

/** Columns of the table for the filters: the last known ones while loading or after a failed query */
const knownFields = ref([]);
watch(fields, (val) => {
   if (val?.length) knownFields.value = val;
});

const keyUsage = computed(() => {
   return results.value.length ? results.value[0].keys : [];
});

const getTableData = async () => {
   if (!props.table || !props.isVisible || isQuering.value) return;
   isQuering.value = true;

   // if table changes clear cached values
   if (lastTable.value !== props.table)
      results.value = [];

   lastTable.value = props.table;

   const getParams = () => ({
      uid: props.connection.uid,
      schema: props.schema,
      table: props.table,
      limit: limit.value,
      page: page.value,
      sortParams: { ...sortParams.value },
      where: [...filters.value] || []
   });
   let params = getParams();
   // The sort was changed while these rows were loading: they are read again, and not shown in the old order
   const isOldSort = () => (params.sortParams.field ?? null) !== (sortParams.value.field ?? null) ||
      (!!params.sortParams.field && params.sortParams.dir !== sortParams.value.dir);

   do {
      params = getParams();

      try { // Table data
         const { status, response } = await Tables.getTableData(params);
         if (isOldSort()) continue;

         if (status === 'success') {
            results.value = [response];
            resultsPage.value = params.page;
         }
         else
            addNotification({ status: 'error', message: response });
      }
      catch (err) {
         addNotification({ status: 'error', message: err.stack });
      }
   } while (isOldSort());

   isQuering.value = false;

   // A first page not full holds all the rows
   if (results.value.length && (resultsPage.value > 1 || results.value[0].rows.length === limit.value))
      updateTotal(totalParams());
};

const hardSort = (params: { field: string; dir: 'asc' | 'desc'}) => {
   sortParams.value = params;
   getTableData();
};

const openPageMenu = () => {
   if (isQuering.value || (results.value.length && results.value[0].rows.length < limit.value && page.value === 1)) return;

   isPageMenu.value = true;
   if (isPageMenu.value)
      setTimeout(() => pageSelect.value.focus(), 20);
};

const setPageNumber = () => {
   isPageMenu.value = false;

   const chosen = pageProxy.value;
   pageProxy.value = page.value;
   if (chosen > 0 && chosen !== page.value)
      guardEdits(() => (page.value = chosen));
};

const pageChange = (direction: 'prev' | 'next') => {
   if (isQuering.value) return;
   if (direction === 'prev' && page.value <= 1) return;
   if (direction === 'next' && results.value[0]?.rows.length !== limit.value) return;
   guardEdits(() => goToPage(direction));
};

const goToPage = (direction: 'prev' | 'next') => {
   if (direction === 'next' && (results.value.length && results.value[0].rows.length === limit.value)) {
      if (!page.value)
         page.value = 2;
      else
         page.value++;
   }
   else if (direction === 'prev' && page.value > 1)
      page.value--;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const showFakerModal = (row?: any) => {
   if (isQuering.value) return;
   if (rowsBusy.value) {
      addNotification({ status: 'warning', message: rowsBusy.value });
      return;
   }
   guardEdits(() => {
      isFakerModal.value = true;
      rowToDuplicate.value = row;
   });
};

const hideFakerModal = () => {
   isFakerModal.value = false;
   rowToDuplicate.value = null;
   fakerFile.value = null;
};

/** File to import, chosen in the explorer before the tab was open */
const fakerFile = ref<string>(null);
const tasksStore = useTasksStore();
watch(() => [tasksStore.pendingFileImport, fields.value.length, props.isVisible], () => {
   if (!props.isVisible || !fields.value.length || isFakerModal.value) return;
   const file = tasksStore.takeFileImport(props.connection.uid, props.schema, props.table);
   if (!file) return;
   fakerFile.value = file;
   showFakerModal();
}, { immediate: true });

/** Rows written by an import into this table (or its schema) appear without a reload by hand */
const stopReloadOnImport = onTaskEnded(task => {
   if (task.status !== 'completed') return;
   if (task.kind === 'copy' && task.targetUid === props.connection.uid && task.targetSchema === props.schema && task.tables?.includes(props.table)) {
      if (!editsCount.value) reloadTable();
      return;
   }
   if (task.uid !== props.connection.uid) return;
   // An SQL file can write in more than one schema
   if ((task.kind === 'import-sql' && task.busy.some(({ schema }) => schema === props.schema)) ||
      (task.kind === 'import-file' && task.schema === props.schema && task.tables?.includes(props.table)))
      if (!editsCount.value) reloadTable();
});
onBeforeUnmount(stopReloadOnImport);

const setRefreshInterval = () => {
   if (refreshInterval.value)
      clearInterval(refreshInterval.value);

   if (+autorefreshTimer.value) {
      refreshInterval.value = setInterval(() => {
         if (!isQuering.value && !editsCount.value)
            reloadTable();
      }, autorefreshTimer.value * 1000);
   }
};

const downloadTable = (format: RowsExportFormat) => {
   queryTable.value.downloadTable(format, props.table);
};

const { isExporting, exportAll, cancelExport } = useRowsExport(props.connection.uid);

/** Every page of the table, as it is shown: filters, order and visible columns */
const shownRows = (): RowsSource => ({
   type: 'table',
   schema: props.schema,
   table: props.table,
   where: [...filters.value],
   sortParams: { ...sortParams.value },
   columns: hiddenColumns.value.length
      ? knownFields.value.map(field => field.name).filter(name => !hiddenColumns.value.includes(name))
      : undefined
});

const { openQuery } = useOpenQuery();

/** The query of the rows shown, to go on from there */
const openAsQuery = async () => {
   const { uid } = props.connection;
   const { schema } = props;
   const { status, response } = await Tables.getRowsQuery({ uid, source: shownRows() });
   if (status === 'success') openQuery({ uid, sql: response as string, schema });
   else addNotification({ status: 'error', message: response as string });
};

/** Every page, on a connection of its own */
const exportAllRows = (format: RowsExportFormat, options: RowsExportOptions) => exportAll(props.table, format, { tabUid: uidGen('T'), source: shownRows() }, options);

const pageRows = computed(() => ({ page: resultsPage.value, limit: limit.value, rows: results.value[0]?.rows?.length ?? 0 }));
const rowsTotal = computed(() => results.value.length ? shownTotal(total.value, pageRows.value) : null);
const exportTotal = computed(() => exportableTotal(total.value, pageRows.value));

const summaryParams = ref<DataSummaryParams>(null);

const showSummary = () => {
   summaryParams.value = { tabUid: uidGen('T'), source: { ...shownRows(), sortParams: undefined } as RowsSource };
};

const copyTable = (format: ExportFormat) => {
   queryTable.value.copyTable(format);
};

const resizeScroller = () => {
   setTimeout(() => queryTable.value.refreshScroller(), 1);
};

const activeFilters = computed(() => activeFiltersCount(appliedFilters.value));

const updateFilters = (clausoles: string[]) => {
   filters.value = clausoles;
   results.value = [];
   page.value = 1;
   pageProxy.value = 1;
   resetTotal();
   resizeScroller();

   const permanentTabs = {
      table: 'data',
      view: 'data',
      trigger: 'trigger-props',
      triggerFunction: 'trigger-function-props',
      function: 'function-props',
      routine: 'routine-props',
      procedure: 'routine-props',
      scheduler: 'scheduler-props'
   } as Record<string, string>;

   newTab({
      uid: props.connection.uid,
      schema: props.schema,
      elementName: props.table,
      type: permanentTabs[props.elementType],
      elementType: props.elementType
   });
   getTableData();
};

/** Filters the data by `state`: the popover draft follows the applied filters */
const applyFilters = (state: TableFilterState) => guardEdits(() => {
   const hasConditions = state.mode === 'raw' ? !!state.raw.trim() : state.rows.length > 0;
   appliedFilters.value = hasConditions ? cloneFilterState(state) : emptyFilterState();
   draftFilters.value = cloneFilterState(appliedFilters.value);
   updateFilters(filterStateToWhere(appliedFilters.value, knownFields.value, props.connection.client));
});

const openFilterPopover = (focusRow: number = null) => {
   columnsPopup.close();
   focusFilterRow.value = focusRow;
   filterPopup.open();
};

/** Closes the editor and keeps its draft */
const closeFilterPopover = () => filterPopup.close();

const toggleFilterPopover = () => {
   if (isFilterOpen.value)
      closeFilterPopover();
   else
      openFilterPopover();
};

const closeColumnsPopover = () => columnsPopup.close();

const toggleColumnsPopover = () => {
   if (isColumnsOpen.value) {
      closeColumnsPopover();
      return;
   }

   filterPopup.close();
   const toggle = columnsPopup.toggleEl();
   if (toggle && popoverAnchor.value) {
      const anchorRect = popoverAnchor.value.getBoundingClientRect();
      const popoverWidth = 320;
      const left = toggle.getBoundingClientRect().left - anchorRect.left;
      columnsPopoverLeft.value = Math.max(0, Math.min(left, anchorRect.width - popoverWidth));
   }
   columnsPopup.open();
};

const applyDraftFilters = () => {
   applyFilters(draftFilters.value);
   closeFilterPopover();
};

/** Edits a condition of the chips: the draft starts again from the applied filters */
const editFilter = async (index: number | null) => {
   if (isFilterOpen.value) {
      closeFilterPopover();
      await nextTick();
   }
   draftFilters.value = cloneFilterState(appliedFilters.value);
   openFilterPopover(index ?? 0);
};

const toggleFilter = (index: number) => {
   const state = cloneFilterState(appliedFilters.value);
   state.rows[index].active = !state.rows[index].active;
   applyFilters(state);
};

const removeFilter = (index: number) => {
   const state = cloneFilterState(appliedFilters.value);
   if (state.mode === 'raw')
      applyFilters(emptyFilterState());
   else {
      state.rows.splice(index, 1);
      applyFilters(state);
   }
};

const clearFilters = () => {
   applyFilters(emptyFilterState());
};

/** "Filter by value" of the cell context menu: adds the condition to the applied ones */
const filterByValue = ({ field, op, value }: { field: string; op: TableFilterOperator; value: string }) => {
   const state = cloneFilterState(appliedFilters.value);
   if (state.mode === 'raw') {
      state.mode = 'builder';
      state.raw = '';
      state.rows = [];
   }
   state.rows.push(newFilterRow(field, op, value ?? ''));
   applyFilters(state);
};

const reloadListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      guardEdits(reloadTable);
};

const openFilterListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      toggleFilterPopover();
};

const nextPageListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      pageChange('next');
};

const prevPageListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      pageChange('prev');
};

/** In an attached database, where the tables can only be read */
const isReadOnlySchema = computed(() => workspacesStore.isReadOnlySchema(props.connection.uid, props.schema));

const openTableSettingTab = () => {
   newTab({
      uid: workspace.value.uid,
      elementName: props.table,
      schema: props.schema,
      type: isTable.value ? 'table-props' : props.elementType === 'view' ? 'view-props' : 'materialized-view-props',
      elementType: props.elementType
   });

   changeBreadcrumbs({
      schema: props.schema,
      table: isTable.value ? props.table : null,
      view: !isTable.value ? props.table : null
   });
};

watch(() => props.schema, () => {
   if (props.isVisible) {
      page.value = 1;
      resetTotal();
      sortParams.value = {} as { field: string; dir: 'asc' | 'desc'};
      getTableData();
      lastTable.value = props.table;
      queryTable.value.resetSort();
   }
});

watch(() => props.table, () => {
   if (props.isVisible) {
      page.value = 1;
      filters.value = [];
      appliedFilters.value = emptyFilterState();
      draftFilters.value = emptyFilterState();
      knownFields.value = [];
      hiddenColumns.value = [];
      closeFilterPopover();
      closeColumnsPopover();
      resetTotal();
      sortParams.value = {} as { field: string; dir: 'asc' | 'desc'};
      getTableData();
      lastTable.value = props.table;
      queryTable.value.resetSort();
   }
});

watch(page, (val, oldVal) => {
   if (val && val > 0 && val !== oldVal) {
      pageProxy.value = page.value;
      getTableData();
   }
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, [props.elementType]: props.table });
});

watch(() => props.isVisible, (val) => {
   if (val && lastTable.value !== props.table)
      getTableData();
});

// The chips bar changes the height left to the results
watch(activeFilters, () => resizeScroller());
watch(() => props.isVisible, (val) => {
   if (!val) {
      closeFilterPopover();
      closeColumnsPopover();
   }
});

// Columns that are no longer in the table (dropped or renamed) are forgotten
watch(knownFields, (val) => {
   if (!val.length || !hiddenColumns.value.length) return;
   const names = new Set(val.map(field => field.name));
   const existing = hiddenColumns.value.filter(name => names.has(name));
   if (existing.length !== hiddenColumns.value.length)
      hiddenColumns.value = existing;
});

// Filters and hidden columns live in the tab: they come back when the tab is restored
const restoreTableState = () => {
   const saved = getWorkspace(props.connection.uid)?.tabs.find(tab => tab.uid === props.tabUid)?.tableState;
   if (!saved) return;

   if (saved.filters) {
      appliedFilters.value = cloneFilterState(saved.filters);
      draftFilters.value = cloneFilterState(saved.filters);
   }
   filters.value = [...(saved.where ?? [])];
   hiddenColumns.value = [...(saved.hiddenColumns ?? [])];
};

const saveTableState = () => {
   if (!props.tabUid) return;
   updateTabTableState({
      uid: props.connection.uid,
      tab: props.tabUid,
      tableState: {
         filters: cloneFilterState(appliedFilters.value),
         where: [...filters.value],
         hiddenColumns: [...hiddenColumns.value]
      }
   });
};

restoreTableState();
watch([appliedFilters, filters, hiddenColumns], saveTableState, { deep: true });

getTableData();

ipcRenderer.on('run-or-reload', reloadListener);
ipcRenderer.on('open-filter', openFilterListener);
ipcRenderer.on('next-page', nextPageListener);
ipcRenderer.on('prev-page', prevPageListener);

onBeforeUnmount(() => {
   clearInterval(refreshInterval.value);
   ipcRenderer.removeListener('run-or-reload', reloadListener);
   ipcRenderer.removeListener('open-filter', openFilterListener);
   ipcRenderer.removeListener('next-page', nextPageListener);
   ipcRenderer.removeListener('prev-page', prevPageListener);
});
</script>

<style lang="scss" scoped>
.workspace-table-filter-toggle {
  position: relative;
}

.workspace-table-filter-badge {
  min-width: 1rem;
  height: 1rem;
  margin-left: 0.3rem;
  padding: 0 0.2rem;
  border-radius: $border-radius;
  background: var(--primary-color);
  color: var(--primary-color-text);
  font-size: 0.6rem;
  font-weight: bold;
  line-height: 1rem;
  text-align: center;
}

.btn-primary .workspace-table-filter-badge {
  background: var(--primary-color-text);
  color: var(--primary-color);
}

.workspace-table-filters-anchor {
  position: relative;
  height: 0;
}
</style>
