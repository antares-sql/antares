<template>
   <div>
      <div
         ref="tableWrapper"
         class="vscroll no-outline"
         :class="{ 'no-type-colors': !dataTypeColors, 'numbers-right': numberAlignment === 'right' }"
         tabindex="0"
         :style="{ 'height': gridHeight + 'px' }"
         @blur="deselectRows"
         @focus="hasFocus = true"
         @keyup.delete="showDeleteConfirmModal"
         @keydown.esc="deselectRows"
      >
         <TableContext
            v-if="isContext"
            :context-event="contextEvent"
            :selected-rows="selectedRows"
            :selected-cell="selectedCell"
            :key-usage="keyUsage"
            :mode="mode"
            :is-changed="!!cellEdits[selectedCell?.id]?.[selectedCell?.orgField]"
            :can-copy-values="isColumnCopyable(selectedCell.orgField)"
            @show-delete-modal="showDeleteConfirmModal"
            @restore-cell="restoreCell"
            @edit-cell="editCell"
            @set-null="setNull"
            @copy-cell="copyCell"
            @fill-cell="fillCell"
            @copy-row="copyRow"
            @copy-values="copyValues($event, selectedCell.orgField, true)"
            @duplicate-row="duplicateRow"
            @go-to-foreign-key="goToForeignKey"
            @filter-by-value="emit('filter-by-value', $event)"
            @close-context="closeContext"
         />
         <HeaderContext
            v-if="headerContext"
            :context-event="headerContext.event"
            :can-choose-columns="hiddenColumns !== null"
            :can-hide="visibleFieldsCount > 1"
            :has-hidden="hiddenSet.size > 0"
            :has-rows="sortedResults.length > 0"
            :can-copy-values="isColumnCopyable(fieldKey(headerContext.field))"
            @action="onHeaderAction"
            @copy-values="copyValues($event, fieldKey(headerContext.field))"
            @close-context="headerContext = null"
         />
         <ul
            v-if="resultSets.length > 1"
            v-tablist="t('general.results')"
            class="tab tab-block result-tabs"
         >
            <li
               v-for="(result, index) in resultSets"
               :key="index"
               class="tab-item"
               :class="{ 'active': resultsetIndex === index }"
               @click="selectResultset(index)"
            >
               <a>{{ result.fields ? result.fields[0]?.tableAlias ?? result.fields[0]?.table : `${t('general.results')} #${index}` }} ({{ result.rows.length }})</a>
            </li>
         </ul>
         <div
            class="text-assistive"
            aria-live="polite"
            aria-atomic="true"
         >
            {{ cellAnnouncement }}
         </div>
         <div
            ref="table"
            class="table table-hover data-grid"
            role="grid"
            :aria-label="t('general.results')"
            :aria-rowcount="sortedResults.length + 1"
            :aria-colcount="visibleFieldsCount + (hasRowNumberHeader ? 1 : 0)"
         >
            <div class="thead">
               <div class="tr" role="row">
                  <div
                     v-if="hasRowNumberHeader"
                     class="th row-number"
                     role="columnheader"
                     :aria-label="t('application.rowNumber')"
                  >
                     <div>#</div>
                  </div>
                  <div
                     v-for="(field, index) in filteredFields"
                     v-show="!hiddenSet.has(field.name)"
                     :key="index"
                     class="th c-hand"
                     :class="{ 'is-numeric': isNumericType(field.type) }"
                     role="columnheader"
                     :aria-sort="ariaSort(field)"
                     :title="`${field.alias || field.name}\n${field.type} ${fieldLength(field) ? `(${fieldLength(field)})` : ''}`"
                  >
                     <button
                        v-if="hiddenRuns.before[field.name]"
                        type="button"
                        class="hidden-columns-marker hidden-columns-marker-before"
                        :title="hiddenMarkerLabel(hiddenRuns.before[field.name])"
                        :aria-label="hiddenMarkerLabel(hiddenRuns.before[field.name])"
                        @click.stop="showColumns(hiddenRuns.before[field.name])"
                     >
                        {{ hiddenRuns.before[field.name].length }}
                     </button>
                     <div
                        class="column-resizable"
                        :style="{ width: columnWidths[index] ? `${columnWidths[index]}px` : undefined }"
                        :class="{
                           'has-marker-before': hiddenRuns.before[field.name],
                           'has-marker-after': hiddenRuns.after.length && field.name === lastVisibleField
                        }"
                     >
                        <div
                           v-button
                           class="table-column-title"
                           @click="sort(field)"
                           @contextmenu.prevent="openHeaderContext($event, field)"
                        >
                           <div
                              v-if="field.key"
                              class="table-column-key"
                              :title="keyName(field.key)"
                           >
                              <BaseIcon
                                 icon-name="key"
                                 :size="14"
                                 class="column-key c-help mr-1"
                                 :class="`key-${field.key}`"
                              />
                           </div>
                           <span class="table-column-name">{{ field.alias || field.name }}</span>
                           <BaseIcon
                              v-if="isSortedBy(field)"
                              :icon-name="currentSort[resultsetIndex].dir === 'asc' ? 'sort-asc' : 'sort-desc'"
                              :size="18"
                              class="sort-icon ml-1"
                           />
                           <BaseIcon
                              v-else
                              icon-name="minus"
                              :size="18"
                              class="sort-icon d-invisible"
                           />
                        </div>
                     </div>
                     <button
                        v-if="hiddenRuns.after.length && field.name === lastVisibleField"
                        type="button"
                        class="hidden-columns-marker hidden-columns-marker-after"
                        :title="hiddenMarkerLabel(hiddenRuns.after)"
                        :aria-label="hiddenMarkerLabel(hiddenRuns.after)"
                        @click.stop="showColumns(hiddenRuns.after)"
                     >
                        {{ hiddenRuns.after.length }}
                     </button>
                     <BaseColumnResizer
                        @resize="setColumnWidth(index, $event)"
                        @fit="fitColumn(index)"
                     />
                  </div>
               </div>
            </div>
            <BaseVirtualScroll
               v-if="resultSets[resultsetIndex] && resultSets[resultsetIndex].rows"
               ref="resultTable"
               :items="sortedResults"
               :item-height="rowHeight"
               class="tbody"
               role="rowgroup"
               :visible-height="gridHeight"
               :scroll-element="scrollElement"
               :offset="isEditingRow ? 50 : 15"
            >
               <template #default="{ items }">
                  <WorkspaceTabQueryTableRow
                     v-for="row in items"
                     :key="row._antares_id"
                     ref="tableRows"
                     :item-height="rowHeight"
                     :row="row"
                     :row-number="showRowNumbers ? rowNumberOffset + rowIndexes.get(row._antares_id) + 1 : null"
                     :fields="fieldsObj"
                     :hidden-keys="hiddenKeys"
                     :key-usage="keyUsage"
                     :edits="cellEdits[row._antares_id]"
                     :element-type="elementType"
                     :class="{ 'selected': selectedRowsSet.has(row._antares_id) }"
                     :selected="selectedRowsSet.has(row._antares_id)"
                     :selected-cell="selectedRows.length === 1 && selectedRowsSet.has(row._antares_id) ? selectedField : null"
                     @start-editing="isEditingRow = true"
                     @stop-editing="isEditingRow = false"
                     @select-row="selectRow"
                     @update-field="updateField($event, row)"
                     @contextmenu="contextMenu"
                     @ctrl-click-cell="handleForeignKeyClick"
                  />
               </template>
            </BaseVirtualScroll>
         </div>
         <div v-if="$slots.empty && !sortedResults.length" class="empty-results">
            <slot name="empty" />
         </div>

         <ConfirmModal
            v-if="isDeleteConfirmModal"
            :confirm-text="t('general.delete')"
            destructive
            irreversible
            @confirm="deleteSelected"
            @hide="hideDeleteConfirmModal"
         >
            <template #header>
               <div class="d-flex">
                  <BaseIcon
                     icon-name="trash"
                     class="mr-1"
                     :size="24"
                  />
                  <span class="cut-text">{{ t('database.deleteRows', selectedRows.length) }}</span>
               </div>
            </template>
            <template #body>
               <div class="mb-2">
                  {{ t('database.confirmToDeleteRows', selectedRows.length) }}
               </div>
            </template>
         </ConfirmModal>

         <ModalExportRows
            v-if="exportRequest"
            :format="exportRequest.format"
            :shown="sortedResults.length"
            :total="exportTotal"
            :table="exportRequest.table"
            :sql-chunks="!!customizations.exportByChunks"
            :auto-increment="exportRequest.autoIncrement.map(position => exportedFields[position]?.alias || exportedFields[position]?.name)"
            @confirm="confirmExport"
            @hide="exportRequest = null"
         />
      </div>
      <div v-if="editsCount" ref="changesBar">
         <TableChanges
            :count="editsCount"
            :disabled="isQuering"
            @save="saveEdits"
            @discard="discardEdits"
            @preview="previewParams = editsParams()"
         />
      </div>
      <ModalRowChangesPreview
         v-if="previewParams"
         :params="previewParams"
         :dialect="customizations.sqlDialect"
         @save="saveEdits"
         @hide="previewParams = null"
      />
      <ModalDiscardChanges
         v-if="guardedAction"
         :message="t('database.discardUnsavedRows')"
         @confirm="runGuardedAction"
         @close="guardedAction = null"
      />
   </div>
</template>

<script setup lang="ts">
/* eslint-disable @typescript-eslint/no-explicit-any */
import { faker } from '@faker-js/faker';
import { BLOB, DATE, DATETIME, LONG_TEXT, STRUCTURED_TEXT, TEXT, TIME } from 'common/fieldTypes';
import { QueryForeign, QueryResult, TableField } from 'common/interfaces/antares';
import { TableRowsUpdateParams, TableUpdateParams } from 'common/interfaces/tableApis';
import { dateTimePattern, formatDateTime, isValidDateTime } from 'common/libs/dates';
import { rowsWithNestedJson } from 'common/libs/exactJson';
import { fakeValue as generateFakeValue } from 'common/libs/fakerCustom';
import { isNumericType } from 'common/libs/numericType';
import { plainNumber } from 'common/libs/plainNumber';
import { escapeAndQuote } from 'common/libs/sqlUtils';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import * as json2php from 'json2php';
import { storeToRefs } from 'pinia';
import { Component, computed, nextTick, onMounted, onUnmounted, onUpdated, Prop, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseColumnResizer from '@/components/BaseColumnResizer.vue';
import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseVirtualScroll from '@/components/BaseVirtualScroll.vue';
import ModalDiscardChanges from '@/components/ModalDiscardChanges.vue';
import ModalExportRows from '@/components/ModalExportRows.vue';
import ModalRowChangesPreview from '@/components/ModalRowChangesPreview.vue';
import TableChanges from '@/components/WorkspaceTabQueryTableChanges.vue';
import TableContext from '@/components/WorkspaceTabQueryTableContext.vue';
import HeaderContext from '@/components/WorkspaceTabQueryTableHeaderContext.vue';
import WorkspaceTabQueryTableRow from '@/components/WorkspaceTabQueryTableRow.vue';
import { useColumnWidths } from '@/composables/useColumnWidths';
import { useFillHeight } from '@/composables/useFillHeight';
import { RowsExportFormat, RowsExportOptions } from '@/composables/useRowsExport';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { autoIncrementColumns, generatedColumns } from '@/libs/autoIncrement';
import { cellText } from '@/libs/cellText';
import { fieldForKey } from '@/libs/charts/chartFields';
import { canCopyValues, columnValues, ColumnValuesFormat } from '@/libs/columnValues';
import { copyItem, copyText } from '@/libs/copyText';
import { shownResultSets } from '@/libs/resultSets';
import { CellEdit, RowEdits, toRowChanges, withCellEdit } from '@/libs/rowEdits';
import { columnsToShowOnly, hiddenColumnRuns, omitColumns } from '@/libs/tableColumns';
import { unproxify } from '@/libs/unproxify';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore } from '@/stores/workspaces';

import { ExportChoice, ExportFormat, exportRows, ExportTotal, formatRows, isLargeExport } from '../libs/exportRows';

const { t } = useI18n();

const settingsStore = useSettingsStore();
const workspacesStore = useWorkspacesStore();
const { getWorkspace, newTab } = workspacesStore;
const { addNotification } = useNotificationsStore();

const { dataTabLimit, defaultCopyType, csvOptions, dataTypeColors, showRowNumbers, numberAlignment, confirmRowEdits } = storeToRefs(settingsStore);

const props = defineProps({
   results: Array as Prop<QueryResult[]>,
   connUid: String,
   isQuering: Boolean,
   mode: String as Prop<'table' | 'query'>,
   page: {
      type: Number,
      required: false
   },
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts, saving and breadcrumbs */
   isActive: Boolean,
   elementType: { type: String, default: 'table' },
   /** Name given to the copied rows when no column comes from a table */
   rowsName: { type: String, default: '' },
   /** Query mode: the query can be run again sorted by a column (a single SELECT) */
   isSortableQuery: { type: Boolean, default: true },
   /** Table mode: names of the hidden columns (v-model). Null where columns can't be hidden (query tabs) */
   hiddenColumns: { type: Array as Prop<string[]>, default: null },
   /**
    * Table mode: rows of the table beyond the ones of the grid, null when the grid holds them all.
    * In query mode it comes from the shown result, read only in part when `truncated`
    */
   total: { type: Object as Prop<ExportTotal>, default: null }
});

const emit = defineEmits<{(e: 'update-field' | 'delete-selected' | 'hard-sort' | 'duplicate-row' | 'filter-by-value', payload: any): void;
   (e: 'update:hiddenColumns', columns: string[]): void;
   /** Changed cells to save together: on success the parent calls `editsSaved` */
   (e: 'update-rows', params: TableRowsUpdateParams): void;
   /** Number of the changed cells not saved yet */
   (e: 'edits-change', count: number): void;
   /** Every row of the source to a file, not only the ones of the grid: the parent knows the source */
   (e: 'export-all', format: RowsExportFormat, options: RowsExportOptions): void;
}>();

const resultTable: Ref<Component & { updateWindow: () => void }> = ref(null);
const tableWrapper: Ref<HTMLDivElement> = ref(null);
const table: Ref<HTMLDivElement> = ref(null);
const resultsSize = ref(0);
const changesBar: Ref<HTMLDivElement> = ref(null);
const changesBarHeight = ref(0);
/** Cells changed and not saved yet, by _antares_id of their row: the grid shows the new values */
const cellEdits: Ref<Record<string, RowEdits>> = ref({});
const previewParams: Ref<TableRowsUpdateParams> = ref(null);
/** What the user asked for and would lose the changed cells, until they confirm it */
const guardedAction: Ref<() => void> = ref(null);
const localResults: Ref<QueryResult<any>[]> = ref([]);
const isContext = ref(false);
/** Rendered rows, in no particular order */
const tableRows = ref<InstanceType<typeof WorkspaceTabQueryTableRow>[]>([]);
const isDeleteConfirmModal = ref(false);
const hasFocus = ref(false);
const contextEvent = ref(null);
const headerContext: Ref<{ event: MouseEvent; field: TableField }> = ref(null);
const selectedCell = ref(null);
const selectedRows = ref([]);
const currentSort: Ref<{field: string; dir: 'asc' | 'desc'; position?: number}[]> = ref([]);
const resultsetIndex = ref(0);
const scrollElement = ref(null);
const rowHeight = ref(23);
const selectedField = ref(null);
const isEditingRow = ref(false);
/** The export dialog is open, for this format. `autoIncrement`: positions in the exported columns */
const exportRequest: Ref<{ format: RowsExportFormat; table: string; autoIncrement: number[] } | null> = ref(null);

const workspaceSchema = computed(() => getWorkspace(props.connUid).breadcrumbs.schema);
const workspaceClient = computed(() => getWorkspace(props.connUid).client);
const customizations = computed(() => getWorkspace(props.connUid).customizations);

const primaryField = computed(() => {
   const primaryFields = fields.value.filter(field => field.key === 'pri');
   const uniqueFields = fields.value.filter(field => field.key === 'uni');

   if ((primaryFields.length > 1 || !primaryFields.length) && (uniqueFields.length > 1 || !uniqueFields.length))
      return null;

   return primaryFields[0] || uniqueFields[0];
});

const isSortable = computed(() => {
   if (props.mode === 'query' && !props.isSortableQuery) return false;
   return fields.value.every(field => field.name);
});

// const isHardSort = computed(() => {
//    return props.mode === 'table' && localResults.value.length === pageSize.value;
// });

/** Position of each row in the grid, by _antares_id: computed only while row numbers are shown */
const rowIndexes = computed(() => {
   const indexes = new Map<string, number>();
   if (showRowNumbers.value)
      sortedResults.value.forEach((row: any, index) => indexes.set(row._antares_id, index));
   return indexes;
});

/** Rows of the previous pages: table data counts on from page to page */
const rowNumberOffset = computed(() => props.mode === 'table' && props.page > 1
   ? (props.page - 1) * dataTabLimit.value
   : 0);

const sortedResults = computed(() => {
   // if (currentSort.value[resultsetIndex.value] && !isHardSort.value) {
   //    const sortObj = currentSort.value[resultsetIndex.value];

   //    return [...localResults.value].sort((a: any, b: any) => {
   //       const modifier = sortObj.dir === 'desc' ? -1 : 1;
   //       let valA = a[sortObj.field];
   //       let valB = b[sortObj.field];

   //       // Handle null values
   //       if (valA === null && valB !== null) return sortObj.dir === 'asc' ? -1 : 1;
   //       if (valA !== null && valB === null) return sortObj.dir === 'asc' ? 1 : -1;
   //       if (valA === null && valB === null) return 0;

   //       valA = typeof valA === 'string' ? valA.toLowerCase() : valA;
   //       valB = typeof valB === 'string' ? valB.toLowerCase() : valB;

   //       if (typeof valA !== 'number' && !isNaN(valA)) valA = String(Number(valA));
   //       if (typeof valB !== 'number' && !isNaN(valB)) valB = String(Number(valB));

   //       if (valA < valB) return -1 * modifier;
   //       if (valA > valB) return 1 * modifier;
   //       return 0;
   //    });
   // }
   // else
   return localResults.value;
});

// O(1) lookups for the rendered rows (selectedRows can hold every row after a select all)
const selectedRowsSet = computed(() => new Set(selectedRows.value));

const resultSets = computed(() => shownResultSets(props.results));
const fields = computed(() => resultSets.value.length ? resultSets.value[resultsetIndex.value].fields : []);
const filteredFields = computed(() => fields.value.reduce((acc, cur) => {
   if (acc.findIndex(f => JSON.stringify(f) === JSON.stringify(cur)))
      acc.push(cur);
   return acc;
}, [] as TableField[]));
const keyUsage = computed(() => resultSets.value.length ? resultSets.value[resultsetIndex.value].keys : []);

const fieldsObj = computed(() => {
   if (sortedResults.value.length) {
      const fieldsObj: { [key: string]: TableField } = {};
      for (const key in sortedResults.value[0]) {
         if (key === '_antares_id') continue;

         fieldsObj[key] = fieldForKey(fields.value, key);
      }
      return fieldsObj;
   }
   return {};
});

/** Column visibility (table mode) */
const hiddenSet = computed(() => new Set(props.hiddenColumns ?? []));
/** Keys of the rows of the hidden columns */
const hiddenKeys = computed(() => new Set(Object.keys(fieldsObj.value).filter(key => hiddenSet.value.has(fieldsObj.value[key]?.name))));
const visibleFieldsCount = computed(() => filteredFields.value.filter(field => !hiddenSet.value.has(field.name)).length);
/** Without columns (no query run yet) the header would be a lone "#" */
const hasRowNumberHeader = computed(() => showRowNumbers.value && filteredFields.value.length > 0);
const hiddenRuns = computed(() => hiddenColumnRuns(filteredFields.value, hiddenSet.value));
const lastVisibleField = computed(() => [...filteredFields.value].reverse().find(field => !hiddenSet.value.has(field.name))?.name);

const setHiddenColumns = (columns: string[]) => {
   emit('update:hiddenColumns', columns);
   // A hidden column can't keep the cell selection
   if (selectedField.value && columns.includes(fieldsObj.value[selectedField.value]?.name))
      selectedField.value = null;
};

const showColumns = (columns: string[]) => {
   setHiddenColumns((props.hiddenColumns ?? []).filter(col => !columns.includes(col)));
};

const hiddenMarkerLabel = (columns: string[]) => t('database.showHiddenColumns', { n: columns.length, columns: columns.join(', ') }, columns.length);

const openHeaderContext = (event: MouseEvent, field: TableField) => {
   headerContext.value = { event, field };
};

const onHeaderAction = (action: 'fit' | 'hide' | 'show-only' | 'show-all') => {
   const field = headerContext.value?.field;
   if (!field) return;

   if (action === 'fit')
      fitColumn(filteredFields.value.indexOf(field));
   else if (action === 'hide')
      setHiddenColumns([...(props.hiddenColumns ?? []), field.name]);
   else if (action === 'show-only')
      setHiddenColumns(columnsToShowOnly(filteredFields.value, field.name));
   else
      setHiddenColumns([]);
};

const fieldLength = (field: TableField) => {
   if ([...BLOB, ...LONG_TEXT, ...STRUCTURED_TEXT].includes(field.type)) return null;
   else if (TEXT.includes(field.type)) return field.charLength;
   else if (field.numScale) return `${field.numPrecision}, ${field.numScale}`;
   return field.length;
};

const keyName = (key: string) => {
   switch (key) {
      case 'pri':
         return 'PRIMARY';
      case 'uni':
         return 'UNIQUE';
      case 'mul':
         return 'INDEX';
      case 'fk':
         return 'REFERENCES';
      default:
         return 'UNKNOWN ' + key;
   }
};

const getTable = (index: number) => {
   if (resultSets.value[index] && resultSets.value[index].fields && resultSets.value[index].fields.length)
      return resultSets.value[index].fields[0].table;
   return '';
};

const getSchema = (index: number) => {
   if (resultSets.value[index] && resultSets.value[index].fields && resultSets.value[index].fields.length)
      return resultSets.value[index].fields[0].schema;
   return workspaceSchema.value;
};

const getPrimaryValue = (row: any) => {
   if (!primaryField.value) return null;

   const primaryFieldName = Object.keys(row).find(prop => [
      primaryField.value.alias,
      primaryField.value.name,
      `${primaryField.value.table}.${primaryField.value.alias}`,
      `${primaryField.value.table}.${primaryField.value.name}`,
      `${primaryField.value.tableAlias}.${primaryField.value.alias}`,
      `${primaryField.value.tableAlias}.${primaryField.value.name}`
   ].includes(prop));
   return row[primaryFieldName];
};

const setLocalResults = () => {
   localResults.value = resultSets.value[resultsetIndex.value] && resultSets.value[resultsetIndex.value].rows
      ? resultSets.value[resultsetIndex.value].rows.map(item => {
         return { ...item, _antares_id: uidGen() };
      })
      : [];
};

const { columnWidths, setColumnWidth, fitColumn, fitNewResults } = useColumnWidths({
   table,
   wrapper: tableWrapper,
   columns: filteredFields,
   rows: sortedResults,
   columnId: field => [field.schema, field.table, field.name, field.alias],
   cellReader: (field, index) => {
      const keys = Object.keys(fieldsObj.value);
      const key = fieldsObj.value[keys[index]] === field ? keys[index] : keys.find(key => fieldsObj.value[key] === field);
      return key ? row => cellText(row[key], field) : null;
   },
   hidden: hiddenSet
});

const { refresh: resizeResults } = useFillHeight(tableWrapper, height => {
   resultsSize.value = height;
   resultTable.value?.updateWindow();
});

const refreshScroller = () => resizeResults();

const editsCount = computed(() => Object.values(cellEdits.value).reduce((count, edits) => count + Object.keys(edits).length, 0));
/** The bar of the changes takes its room from the grid: the rows don't move */
const gridHeight = computed(() => Math.max(0, resultsSize.value - changesBarHeight.value));
/** The changed cells wait to be saved together. Setting off: only the ones already changed do */
const isStaging = computed(() => confirmRowEdits.value || editsCount.value > 0);

const setRowEdits = (rowId: string, edits: RowEdits) => {
   const all = { ...cellEdits.value };
   if (Object.keys(edits).length) all[rowId] = edits;
   else delete all[rowId];
   cellEdits.value = all;
};

const stageEdit = (rowId: string, { field, key = field, type, content }: { field: string; key?: string; type: string; content: unknown }) => {
   const row: any = localResults.value.find((lr: any) => lr._antares_id === rowId);
   const edit: CellEdit = { field, type: type.toUpperCase(), content, original: row[key] };
   const edits = withCellEdit(cellEdits.value[rowId] ?? {}, key, edit, fieldsObj.value[key]?.length);
   row[key] = edits[key] ? content : cellEdits.value[rowId]?.[key]?.original ?? row[key];
   setRowEdits(rowId, edits);
};

const restoreCell = () => {
   const { id, orgField } = selectedCell.value;
   const row: any = localResults.value.find((lr: any) => lr._antares_id === id);
   const { [orgField]: edit, ...others } = cellEdits.value[id];
   row[orgField] = edit.original;
   setRowEdits(id, others);
};

const discardEdits = () => {
   for (const row of localResults.value as any[]) {
      const edits = cellEdits.value[row._antares_id];
      for (const key in edits) row[key] = edits[key].original;
   }
   cellEdits.value = {};
   focusGridFromKeyboard();
};

const editsParams = (): TableRowsUpdateParams => ({
   uid: props.connUid,
   primary: primaryField.value?.name,
   schema: getSchema(resultsetIndex.value),
   table: getTable(resultsetIndex.value),
   rows: (localResults.value as any[])
      .filter(row => cellEdits.value[row._antares_id])
      .map(row => toRowChanges(row, cellEdits.value[row._antares_id], fieldsObj.value, getPrimaryValue))
});

const saveEdits = () => {
   if (editsCount.value && !props.isQuering) emit('update-rows', editsParams());
};

/** The changed cells are in the database: the grid already shows them */
const editsSaved = () => {
   cellEdits.value = {};
   focusGridFromKeyboard();
};

/** The bar goes away with its buttons: the focus of the keyboard goes back to the grid */
const focusGridFromKeyboard = () => {
   if (isKeyboardModality()) tableWrapper.value?.focus({ preventScroll: true });
};

/** Runs an action that reads the rows again: with changed cells not saved, only if the user agrees to lose them */
const guardEdits = (action: () => void) => {
   if (editsCount.value) guardedAction.value = action;
   else action();
};

const runGuardedAction = () => {
   const action = guardedAction.value;
   guardedAction.value = null;
   discardEdits();
   action();
};

/** Save shortcut: in a query tab with the focus in the editor it saves the file instead */
const canSaveEdits = () => editsCount.value > 0 && !document.activeElement?.closest('.cm-editor');

const saveContentListener = async () => {
   if (!props.isActive || document.querySelectorAll('.modal.active').length) return;
   // The cell still open in its editor is saved too
   if (isEditingRow.value) {
      (document.activeElement as HTMLElement)?.blur();
      await nextTick();
   }
   if (canSaveEdits()) saveEdits();
};

watch(editsCount, async (count, previous) => {
   emit('edits-change', count);
   if (!!count === !!previous) return;
   await nextTick();
   changesBarHeight.value = changesBar.value?.offsetHeight ?? 0;
   await nextTick();
   if (count) scrollToCell(scrollElement.value?.querySelector('.td.selected'));
});

const updateField = (payload: { field: string; key?: string; type: string; content: any }, row: { [key: string]: any }) => {
   if (isStaging.value) {
      stageEdit(row._antares_id, payload);
      return;
   }

   const orgRow: any = localResults.value.find((lr: any) => lr._antares_id === row._antares_id);

   Object.keys(orgRow).forEach(key => { // remap the row
      if (orgRow[key] instanceof Date && isValidDateTime(orgRow[key])) { // if datetime
         const precision = fields.value.find(field => field.name === key)?.datePrecision;
         orgRow[key] = formatDateTime(orgRow[key], dateTimePattern(precision));
      }
   });

   const params = {
      primary: primaryField.value?.name,
      schema: getSchema(resultsetIndex.value),
      table: getTable(resultsetIndex.value),
      id: getPrimaryValue(orgRow),
      row,
      orgRow,
      ...payload
   };
   emit('update-field', params);
};

const closeContext = () => {
   isContext.value = false;

   // After a mouse click on a menu item the focus is lost: give it back to the grid, so that
   // the shortcuts keep working and a click elsewhere clears the selection as before
   nextTick(() => {
      const active = document.activeElement;
      if (!isDeleteConfirmModal.value && (!active || active === document.body))
         tableWrapper.value?.focus({ preventScroll: true });
   });
};

/**
 * Escapes an identifier (schema, table, or field name) for safe use in SQL queries.
 * Handles embedded quote characters by doubling them according to database conventions.
 * @param wrapper - The engine identifier quote (customizations.elementsWrapper: ` for MySQL/MariaDB, " for the others)
 * @param identifier - The identifier to escape
 * @returns The escaped and quoted identifier
 */
const escapeIdentifier = (wrapper: string, identifier: unknown): string => {
   // Validate identifier is a string
   if (typeof identifier !== 'string')
      throw new Error(`Invalid identifier: expected string, got ${typeof identifier}`);

   return wrapper + identifier.replaceAll(wrapper, wrapper + wrapper) + wrapper;
};

const buildForeignKeyQuery = (fk: QueryForeign, value: any): string => {
   const schema = fk.refSchema;
   const table = fk.refTable;
   const field = fk.refField;
   const wrapper = customizations.value.elementsWrapper || '"';

   // Quote and escape identifiers with the engine identifier quote
   let quotedTable: string;

   // Build the quoted table reference (with optional schema)
   if (schema && typeof schema === 'string')
      quotedTable = `${escapeIdentifier(wrapper, schema)}.${escapeIdentifier(wrapper, table)}`;

   else
      quotedTable = escapeIdentifier(wrapper, table);

   const quotedField = escapeIdentifier(wrapper, field);

   // Format the value for the WHERE clause
   let formattedValue: string;
   if (value === null)
      return `SELECT * FROM ${quotedTable} WHERE ${quotedField} IS NULL`;

   else if (typeof value === 'string')
      formattedValue = escapeAndQuote(value, workspaceClient.value);

   else if (typeof value === 'number' || typeof value === 'bigint')
      formattedValue = String(value);

   else if (typeof value === 'boolean')
      formattedValue = value ? 'TRUE' : 'FALSE';

   else
      formattedValue = escapeAndQuote(String(value), workspaceClient.value);

   return `SELECT * FROM ${quotedTable} WHERE ${quotedField} = ${formattedValue}`;
};

const goToForeignKey = (fk: QueryForeign) => {
   if (!selectedCell.value) return;

   // Get the current cell value
   const selectedRow = localResults.value.find((row: any) => row._antares_id === selectedRows.value[0]);
   if (!selectedRow) return;

   // Find the actual field value - handle both "field" and "table.field" formats
   let cellValue: any;
   const orgField = selectedCell.value.orgField;
   if (orgField in selectedRow)
      cellValue = selectedRow[orgField];

   else {
      // Try with just the field name
      const fieldName = orgField.includes('.') ? orgField.split('.').pop() : orgField;
      const matchingKey = Object.keys(selectedRow).find(k => k === fieldName || k.endsWith(`.${fieldName}`));
      if (matchingKey)
         cellValue = selectedRow[matchingKey];
   }

   const sql = buildForeignKeyQuery(fk, cellValue);
   newTab({ uid: props.connUid, content: sql, type: 'query', schema: fk.refSchema || workspaceSchema.value, autorun: true });
};

const handleForeignKeyClick = (payload: { keyUsage: QueryForeign; value: any }) => {
   const sql = buildForeignKeyQuery(payload.keyUsage, payload.value);
   newTab({ uid: props.connUid, content: sql, type: 'query', schema: payload.keyUsage.refSchema || workspaceSchema.value, autorun: true });
};

const showDeleteConfirmModal = (e: any) => {
   if (e && e.code !== 'Delete') return;
   if (e && e.path && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.path[0].tagName))
      return;
   if (selectedRows.value.length === 0) return;

   guardEdits(() => {
      isDeleteConfirmModal.value = true;
   });
   isContext.value = false;
};

const hideDeleteConfirmModal = () => {
   isDeleteConfirmModal.value = false;
};

const deleteSelected = () => {
   closeContext();
   const rows = JSON.parse(JSON.stringify(localResults.value)).filter((row: any) => selectedRowsSet.value.has(row._antares_id)).map((row: any) => {
      delete row._antares_id;
      return row;
   });

   const params = {
      primary: primaryField.value?.name,
      schema: getSchema(resultsetIndex.value),
      table: getTable(resultsetIndex.value),
      rows
   };
   emit('delete-selected', params);
};

/** Opens the editor of the cell the menu was opened on, as a double click on it */
const editCell = () => {
   const { id, orgField } = selectedCell.value;
   tableRows.value.find(({ $props }) => $props.row._antares_id === id)?.editCell(orgField);
};

const setNull = () => {
   const row: any = localResults.value.find((row: any) => selectedRowsSet.value.has(row._antares_id));
   if (isStaging.value) {
      stageEdit(row._antares_id, { ...selectedCell.value, key: selectedCell.value.orgField, content: null });
      return;
   }

   const params = {
      primary: primaryField.value?.name,
      schema: getSchema(resultsetIndex.value),
      table: getTable(resultsetIndex.value),
      id: getPrimaryValue(row),
      row,
      orgRow: row,
      field: selectedCell.value.field,
      key: selectedCell.value.orgField,
      content: null as string
   };
   emit('update-field', params);
};

const copyCell = () => {
   const row: any = localResults.value.find((row: any) => selectedRowsSet.value.has(row._antares_id));
   const cellName = Object.keys(row).find(prop => [
      selectedCell.value.field,
      selectedCell.value.orgField,
      `${fields.value[0].table}.${selectedCell.value.field}`,
      `${fields.value[0].tableAlias}.${selectedCell.value.field}`
   ].includes(prop));
   let valueToCopy = row[cellName];
   if (typeof valueToCopy === 'object')
      valueToCopy = JSON.stringify(valueToCopy);
   copyText(plainNumber(valueToCopy));
};

/** The table the copied rows belong to: computed columns have none */
const copiedTable = () => resultSets.value[resultsetIndex.value]?.fields?.find(field => field.table)?.table || props.rowsName;

const rowsCopied = (n: number) => t('database.rowsCopied', { n }, n);

/** One row as an object, more of them as a list */
const copiedJson = (content: object | object[]) => {
   const rows = rowsWithNestedJson([content].flat(), fieldsObj.value, workspaceClient.value);
   return JSON.stringify(Array.isArray(content) ? rows : rows[0]);
};

const copyRow = (format: string) => {
   const message = rowsCopied(selectedRows.value.length);

   if (format === 'csv' || format === 'sql' || format === 'md') {
      // As the exports: the JSON conversion below would break the binary values
      copyText(formatRows({
         type: format,
         content: getFormatRows(format, localResults.value.filter((row: any) => selectedRowsSet.value.has(row._antares_id))),
         fields: getExportableFields(),
         client: workspaceClient.value,
         table: copiedTable(),
         csvOptions: csvOptions.value
      }), message);
      return;
   }

   let contentToCopy;

   if (selectedRows.value.length === 1) {
      const row = localResults.value.find((row: any) => selectedRowsSet.value.has(row._antares_id));
      const rowToCopy = unproxify(row);
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      delete rowToCopy._antares_id;
      contentToCopy = omitColumns([rowToCopy], hiddenKeys.value)[0];
   }
   else {
      contentToCopy = omitColumns(unproxify(localResults.value).filter((row: any) => selectedRowsSet.value.has(row._antares_id)).map((row: any) => {
         delete row._antares_id;
         return row;
      }), hiddenKeys.value);
   }

   if (format === 'json')
      copyText(copiedJson(contentToCopy), message);
   else if (format === 'html') {
      const arrayContent = new Array<string[]>();
      if (!Array.isArray(contentToCopy)) contentToCopy = [contentToCopy];

      for (const row of contentToCopy)
         arrayContent.push(Object.values(row).map(plainNumber));

      const htmlContent = createHtmlTable(arrayContent);
      const htmlBlob = new Blob([htmlContent.outerHTML], { type: 'text/html' });
      const textBlob = new Blob([arrayContent.map(row => row.join('\t')).join('\n')], { type: 'text/plain' });
      copyItem({ 'text/plain': textBlob, 'text/html': htmlBlob }, message);
   }
   else if (format === 'php') {
      if (!Array.isArray(contentToCopy)) contentToCopy = [contentToCopy];
      const printer = json2php.make({ linebreak: '\n', indent: '\t', shortArraySyntax: true });
      const phpString = printer(contentToCopy);
      copyText(phpString, message);
   }
};

/** Key of the field in the rows */
const fieldKey = (field: TableField) => Object.keys(fieldsObj.value).find(key => fieldsObj.value[key] === field);

const isColumnCopyable = (key: string) => canCopyValues(fieldsObj.value[key]?.type, sortedResults.value.map((row: any) => row[key]));

/** The values of a column in the rows of the grid, or only in the selected ones */
const copyValues = (format: ColumnValuesFormat, key: string, onlySelected = false) => {
   const rows = onlySelected
      ? sortedResults.value.filter((row: any) => selectedRowsSet.value.has(row._antares_id))
      : sortedResults.value;
   const { text, count } = columnValues(rows.map((row: any) => row[key]), format, fieldsObj.value[key], workspaceClient.value);

   const message = t('database.valuesCopied', { n: count }, count);
   if (count) copyText(text, message);
   else addNotification({ status: 'warning', message, isCopy: true });
};

const createHtmlTable = (tableData: Array<string[]>) => {
   const table = document.createElement('table');
   const tableBody = document.createElement('tbody');
   tableData.forEach(function (rowData: Array<string>) {
      const row = document.createElement('tr');

      rowData.forEach(function (cellData: string) {
         const cell = document.createElement('td');
         cell.appendChild(document.createTextNode(cellData));
         row.appendChild(cell);
      });

      tableBody.appendChild(row);
   });

   table.appendChild(tableBody);
   return table;
};

const fillCell = (event: { name: string; group: string; type: string }) => {
   const row: any = localResults.value.find((row: any) => selectedRowsSet.value.has(row._antares_id));
   let fakeValue;
   let datePrecision = '';

   if (['datetime', 'time'].includes(event.group)) {
      for (let i = 0; i < selectedCell.value.length; i++)
         datePrecision += i === 0 ? '.S' : 'S';
   }

   fakeValue = generateFakeValue(faker, event.group, event.name);
   const isDateType = [...DATE, ...DATETIME].includes(selectedCell.value.type);
   if (isDateType)
      fakeValue = formatDateTime(fakeValue as Date | string | number, `YYYY-MM-DD HH:mm:ss${datePrecision}`);
   else if (['string', 'number'].includes(typeof fakeValue)) {
      if (typeof fakeValue === 'number')
         fakeValue = String(fakeValue);
      if (selectedCell.value.length)
         fakeValue = fakeValue.substring(0, selectedCell.value.length < 1024 ? Number(selectedCell.value.length) : 1024);
   }
   else if (TIME.includes(selectedCell.value.type))
      fakeValue = formatDateTime(fakeValue as Date | string | number, `HH:mm:ss${datePrecision}`);

   if (isStaging.value) {
      stageEdit(row._antares_id, { ...selectedCell.value, key: selectedCell.value.orgField, content: fakeValue });
      return;
   }

   const params = {
      primary: primaryField.value?.name,
      schema: getSchema(resultsetIndex.value),
      table: getTable(resultsetIndex.value),
      id: getPrimaryValue(row),
      row,
      orgRow: row,
      field: selectedCell.value.field,
      key: selectedCell.value.orgField,
      content: fakeValue
   };

   emit('update-field', params);
};

const duplicateRow = () => {
   const row = localResults.value.find((row: any) => selectedRowsSet.value.has(row._antares_id));
   const rowToDuplicate = JSON.parse(JSON.stringify(row));
   delete rowToDuplicate._antares_id;
   emit('duplicate-row', rowToDuplicate);
};

const applyUpdate = (params: TableUpdateParams) => {
   const { primary, id, field, table, content, key, row: editedRow } = params;

   localResults.value = localResults.value.map((row: any) => {
      if (key && key in row) { // Key of the edited cell, also with table aliases (#637)
         const isSameRecord = primaryField.value && id !== null && id !== undefined
            ? getPrimaryValue(row) === id
            : row._antares_id === editedRow?._antares_id;

         if (isSameRecord)
            row[key] = content;
      }
      else if (row[primary] === id)// only fieldName
         row[field] = content;
      else if (row[`${table}.${primary}`] === id)// table.fieldName
         row[`${table}.${field}`] = content;

      return row;
   });
};

const selectRow = (event: KeyboardEvent, row: any, field: string) => {
   selectedField.value = field;
   const selectedRowId = row._antares_id;

   if (event.ctrlKey || event.metaKey) {
      if (selectedRows.value.includes(selectedRowId))
         selectedRows.value = selectedRows.value.filter(el => el !== selectedRowId);
      else
         selectedRows.value.push(selectedRowId);
   }
   else if (event.shiftKey) {
      if (!selectedRows.value.length)
         selectedRows.value.push(selectedRowId);
      else {
         const lastID = selectedRows.value.slice(-1)[0];
         const lastIndex = sortedResults.value.findIndex((el: any) => el._antares_id === lastID);
         const clickedIndex = sortedResults.value.findIndex((el: any) => el._antares_id === selectedRowId);
         if (lastIndex > clickedIndex) {
            for (let i = clickedIndex; i < lastIndex; i++)
               selectedRows.value.push((sortedResults.value[i] as any)._antares_id);
         }
         else if (lastIndex < clickedIndex) {
            for (let i = clickedIndex; i > lastIndex; i--)
               selectedRows.value.push((sortedResults.value[i] as any)._antares_id);
         }
      }
   }
   else
      selectedRows.value = [selectedRowId];
};

const selectAllRows = (e: KeyboardEvent) => {
   if ((e.target as HTMLElement).classList.contains('editable-field')) return;

   selectedField.value = 0;
   selectedRows.value = localResults.value.reduce((acc, curr: any) => {
      acc.push(curr._antares_id);
      return acc;
   }, []);
};

const deselectRows = (e: Event) => {
   // The context menu takes the focus when it opens: its actions work on the current selection
   if (e.type === 'blur' && isContext.value) return;
   // Asking whether to lose the changed cells, before an action on the selected rows
   if (guardedAction.value) return;

   if (!isEditingRow.value) {
      if (!isDeleteConfirmModal.value)
         selectedRows.value = [];

      if (e.type === 'blur')
         hasFocus.value = false;
   }

   selectedField.value = null;
};

const contextMenu = (event: MouseEvent, cell: any) => {
   if ((event.target as HTMLElement).localName === 'input') return;

   selectedCell.value = cell;
   if (!selectedRows.value.includes(cell.id))
      selectedRows.value = [cell.id];
   contextEvent.value = event;
   isContext.value = true;
};

/** Position in the result, from 1: the columns of a query can have the same name */
const fieldPosition = (field: TableField) => fields.value.indexOf(field) + 1;

const isSortedBy = (field: TableField) => {
   const sort = currentSort.value[resultsetIndex.value];
   if (!sort?.field) return false;
   return props.mode === 'query' ? sort.position === fieldPosition(field) : sort.field === field.name;
};

const ariaSort = (field: TableField) => {
   if (!isSortedBy(field)) return undefined;
   return currentSort.value[resultsetIndex.value].dir === 'asc' ? 'ascending' : 'descending';
};

/** Read by screen readers (live region) while moving between cells with the keyboard */
const cellAnnouncement = computed(() => {
   if (selectedRows.value.length !== 1 || !selectedField.value) return '';
   const index = sortedResults.value.findIndex((row: any) => row._antares_id === selectedRows.value[0]);
   if (index < 0) return '';
   const value = (sortedResults.value[index] as any)[selectedField.value];
   const text = value === null || value === undefined
      ? 'NULL'
      : typeof value === 'object' && !(value instanceof Date) ? JSON.stringify(value) : String(value);
   const changed = cellEdits.value[selectedRows.value[0]]?.[selectedField.value] ? ` (${t('database.notSaved')})` : '';
   return `${selectedField.value}: ${text.slice(0, 200)}${changed}. ${t('database.row')} ${index + 1} / ${sortedResults.value.length}`;
});

/** Also while the rows are loading: the tab reads them again with the last sort chosen */
const sort = (field: TableField) => {
   if (!isSortable.value) return;
   guardEdits(() => sortBy(field));
};

const sortBy = (field: TableField) => {
   selectedRows.value = [];

   if (isSortedBy(field)) {
      if (currentSort.value[resultsetIndex.value].dir === 'asc')
         currentSort.value[resultsetIndex.value].dir = 'desc';
      else
         resetSort();
   }
   else {
      currentSort.value[resultsetIndex.value] = {
         field: field.name,
         dir: 'asc',
         position: fieldPosition(field)
      };
   }

   // if (isHardSort.value) {
   emit('hard-sort', {
      field: currentSort.value[resultsetIndex.value].field,
      dir: currentSort.value[resultsetIndex.value].dir,
      // To sort queries by column number (names can repeat or be expressions)
      position: fieldPosition(field)
   });
   // }
};

const resetSort = () => {
   currentSort.value[resultsetIndex.value] = {
      field: null,
      dir: 'asc'
   };
};

const selectResultset = (index: number) => {
   if (index === resultsetIndex.value) return;
   guardEdits(() => {
      resultsetIndex.value = index;
   });
};

/** Exports and copies hold what the grid shows: the hidden columns are left out */
const getExportableRows = (rows: any[] = sortedResults.value) => rows.map((row: any) => {
   const clonedRow = { ...row };
   delete clonedRow._antares_id;
   for (const key of hiddenKeys.value) delete clonedRow[key];
   return clonedRow;
});

/** Columns of the exports, in the order of the result */
const exportedFields = computed(() => fields.value.filter(field => !hiddenSet.value.has(field.name)));

/** Rows in the given format: a SQL INSERT can't hold the generated columns. `omitted`: positions of other columns left out */
const getFormatRows = (format: ExportFormat, rows?: any[], omitted: number[] = []) => {
   const omittedFields = omittedColumns(format, omitted).map(position => exportedFields.value[position]);
   const keys = new Set(Object.keys(fieldsObj.value).filter(key => omittedFields.includes(fieldsObj.value[key])));
   return omitColumns(getExportableRows(rows), keys);
};

const omittedColumns = (format: RowsExportFormat, omitted: number[]) => format === 'sql'
   ? [...generatedColumns(exportedFields.value), ...omitted]
   : omitted;

const getExportableFields = () => {
   const exportable = JSON.parse(JSON.stringify(fieldsObj.value)) as {
      [key: string]: { type: string; datePrecision: number };
   };
   for (const key of hiddenKeys.value) delete exportable[key];
   return exportable;
};

const copyTable = async (format: ExportFormat) => {
   if (!sortedResults.value || !sortedResults.value.length) return;

   const content = formatRows({
      type: format,
      content: getFormatRows(format),
      fields: getExportableFields(),
      client: workspaceClient.value,
      table: copiedTable()
   });

   await copyText(content, rowsCopied(sortedResults.value.length));
};

/** Rows beyond the ones of the grid: given by the table tab, or the shown result of a query read only in part */
const exportTotal = computed((): ExportTotal | null => {
   if (props.total) return props.total;
   return resultSets.value[resultsetIndex.value]?.truncated ? { count: null, estimate: true, capped: false } : null;
});

/**
 * Exports to a file. A dialog asks first which rows when the grid doesn't hold them all, and the options of the format
 * (CSV, SQL INSERT split by the engine): otherwise the file is written at once. Parquet always writes all the rows,
 * the dialog only warns about a large export
 */
const downloadTable = async (format: RowsExportFormat, table: string) => {
   if (!sortedResults.value) return;

   const autoIncrement = format === 'sql' ? await autoIncrementColumns(props.connUid, exportedFields.value) : [];

   const needsDialog = format === 'parquet'
      ? isLargeExport(exportTotal.value)
      : format === 'csv' || (format === 'sql' && (customizations.value.exportByChunks || autoIncrement.length > 0)) || !!exportTotal.value;
   if (needsDialog) exportRequest.value = { format, table, autoIncrement };
   else confirmExport({ all: format === 'parquet' }, { format, table, autoIncrement });
};

const confirmExport = (choice: ExportChoice, request = exportRequest.value) => {
   exportRequest.value = null;
   const { format, table } = request;
   const omitted = choice.omitAutoIncrement ? request.autoIncrement : [];
   if (format === 'parquet' || choice.all) {
      emit('export-all', format, { table: choice.sqlOptions?.targetTable || table, csvOptions: choice.csvOptions, sqlOptions: choice.sqlOptions, omitColumns: omittedColumns(format, omitted) });
      return;
   }

   exportRows({
      type: format,
      content: getFormatRows(format, undefined, omitted),
      fields: getExportableFields(),
      client: workspaceClient.value,
      table,
      page: props.page,
      sqlOptions: choice.sqlOptions || null,
      csvOptions: choice.csvOptions || null
   });
};

const onKey = async (e: KeyboardEvent) => {
   if (!props.isActive)
      return;

   if (!hasFocus.value)
      return;

   if (isEditingRow.value)
      return;

   if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA' && !e.altKey)
      selectAllRows(e);

   if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC' && !e.altKey) {
      const copyType = defaultCopyType.value;
      if (selectedRows.value.length >= 1) {
         if (selectedRows.value.length === 1 && copyType === 'cell')
            await copyText(selectedCellText());
         else if (selectedRows.value.length > 1 && copyType === 'cell')
            copyRow('html');
         else
            copyRow(copyType);
      }
   }

   // row navigation stuff
   if (!(e.ctrlKey || e.metaKey) && (e.code.includes('Arrow') || e.code === 'Tab') && sortedResults.value.length > 0 && !e.altKey) {
      const aviableFields = Object.keys(sortedResults.value[0]).slice(0, -1) // removes _antares_id
         .filter(key => !hiddenKeys.value.has(key));

      // Tab leaves the grid (no keyboard trap) when no row is selected or from the last/first cell of the row
      if (e.code === 'Tab') {
         const fieldIndex = aviableFields.indexOf(selectedField.value);
         const atEdge = e.shiftKey ? fieldIndex <= 0 : fieldIndex === aviableFields.length - 1;
         if (!selectedRows.value.length || atEdge) return;
      }

      e.preventDefault();

      if (!selectedField.value)
         selectedField.value = aviableFields[0];

      const selectedId = selectedRows.value[0];
      const selectedIndex = sortedResults.value.findIndex((row: any) => row._antares_id === selectedId);
      const selectedFieldIndex = aviableFields.findIndex(field => field === selectedField.value);
      let nextIndex = 0;
      let nextFieldIndex = 0;

      if (selectedIndex > -1) {
         switch (e.code) {
            case 'ArrowDown':
               nextIndex = selectedIndex + 1;
               nextFieldIndex = selectedFieldIndex;

               if (nextIndex > sortedResults.value.length - 1)
                  nextIndex = sortedResults.value.length - 1;

               break;
            case 'ArrowUp':
               nextIndex = selectedIndex - 1;
               nextFieldIndex = selectedFieldIndex;

               if (nextIndex < 0)
                  nextIndex = 0;

               break;

            case 'ArrowRight':
               nextIndex = selectedIndex;
               nextFieldIndex = selectedFieldIndex + 1;

               if (nextFieldIndex > aviableFields.length - 1)
                  nextFieldIndex = 0;

               break;

            case 'ArrowLeft':
               nextIndex = selectedIndex;
               nextFieldIndex = selectedFieldIndex - 1;

               if (nextFieldIndex < 0)
                  nextFieldIndex = aviableFields.length - 1;

               break;

            case 'Tab':
               nextIndex = selectedIndex;
               if (e.shiftKey) {
                  nextFieldIndex = selectedFieldIndex - 1;
                  if (nextFieldIndex < 0)
                     nextFieldIndex = aviableFields.length - 1;
               }
               else {
                  nextFieldIndex = selectedFieldIndex + 1;
                  if (nextFieldIndex > aviableFields.length - 1)
                     nextFieldIndex = 0;
               }
         }
      }

      if (sortedResults.value[nextIndex] && nextIndex !== selectedIndex) {
         selectedRows.value = [(sortedResults.value[nextIndex] as any)._antares_id];
         await revealSelectedCell();
      }

      if (aviableFields[nextFieldIndex] && nextFieldIndex !== selectedFieldIndex) {
         selectedField.value = aviableFields[nextFieldIndex];
         await revealSelectedCell();
      }
   }
};

const selectedCellElement = () => scrollElement.value.querySelector<HTMLElement>('.td.selected');

/** Text of the selected cell, whose row is not rendered when scrolled away */
const selectedCellText = () => {
   const element = selectedCellElement();
   if (element) return element.innerText;
   const row: any = localResults.value.find((row: any) => row._antares_id === selectedRows.value[0]);
   const value = row?.[selectedField.value] ?? null;
   return value === null ? '' : cellText(value, fieldsObj.value[selectedField.value]);
};

const revealSelectedCell = async () => {
   await nextTick();
   if (!selectedCellElement()) {
      const index = sortedResults.value.findIndex((row: any) => row._antares_id === selectedRows.value[0]);
      scrollElement.value.scrollTop = index * rowHeight.value;
      resultTable.value?.updateWindow();
      await nextTick();
   }
   scrollToCell(selectedCellElement());
};

const scrollToCell = (el: HTMLElement) => {
   if (!el) return;
   const visYMin = scrollElement.value.scrollTop;
   const visYMax = scrollElement.value.scrollTop + scrollElement.value.clientHeight - el.clientHeight;
   const visXMin = scrollElement.value.scrollLeft;
   const visXMax = scrollElement.value.scrollLeft + scrollElement.value.clientWidth - el.clientWidth;

   if (el.offsetTop < visYMin)
      scrollElement.value.scrollTop = el.offsetTop;

   else if (el.offsetTop >= visYMax)
      scrollElement.value.scrollTop = el.offsetTop - scrollElement.value.clientHeight + el.clientHeight;

   if (el.offsetLeft < visXMin)
      scrollElement.value.scrollLeft = el.offsetLeft;

   else if (el.offsetLeft >= visXMax)
      scrollElement.value.scrollLeft = el.offsetLeft - scrollElement.value.clientWidth + el.clientWidth;
};

defineExpose({
   applyUpdate,
   editsSaved,
   guardEdits,
   canSaveEdits,
   editsCount,
   refreshScroller,
   resetSort,
   resizeResults,
   downloadTable,
   copyTable,
   resultsetIndex
});

watch(() => props.results, () => {
   cellEdits.value = {};
   setLocalResults();
   resultsetIndex.value = 0;
   fitNewResults();
});

watch(resultsetIndex, () => {
   setLocalResults();
   fitNewResults();
});

onUpdated(() => {
   if (table.value)
      refreshScroller();

   if (tableWrapper.value)
      scrollElement.value = tableWrapper.value;
});

onMounted(() => {
   window.addEventListener('keydown', onKey);
   ipcRenderer.on('save-content', saveContentListener);
});

onUnmounted(() => {
   window.removeEventListener('keydown', onKey);
   ipcRenderer.removeListener('save-content', saveContentListener);
});

</script>

<style lang="scss" scoped>
.vscroll {
   height: 1000px;
   overflow: auto;
   overflow-anchor: none;
}

// Under the headers, in sight also when they are scrolled sideways
.empty-results {
   position: sticky;
   left: 0;
}

// Hidden columns: a marker where they were, with how many; a click shows them again
// More specific than the padding of `.th > div` in main.scss
.table .th > .column-resizable.has-marker-before {
   padding-left: 1.1rem;
}

.table .th > .column-resizable.has-marker-after {
   padding-right: 1.1rem;
}

.hidden-columns-marker {
   position: absolute;
   top: 50%;
   z-index: 2;
   min-width: 0.8rem;
   height: 0.8rem;
   padding: 0 0.1rem;
   border: 0;
   border-radius: calc(var(--radius) / 2);
   background: var(--primary-color);
   color: var(--primary-color-text);
   font-size: 0.55rem;
   font-weight: 700;
   line-height: 0.8rem;
   transform: translateY(-50%);
   cursor: pointer;

   &:hover {
      background: var(--primary-color-dark);
   }
}

.hidden-columns-marker-before {
   left: 0.1rem;
}

.hidden-columns-marker-after {
   right: 0.1rem;
}

.result-tabs {
   background: transparent !important;
   margin: 0;
}
</style>
