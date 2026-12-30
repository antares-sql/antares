<template>
   <div
      class="workspace-query-results data-table"
      :class="{'no-type-colors': !dataTypeColors, 'numbers-right': numberAlignment === 'right'}"
      tabindex="0"
      role="region"
      :aria-label="label"
   >
      <div
         class="table table-hover"
         role="table"
         :aria-label="label"
      >
         <div class="thead" role="rowgroup">
            <div class="tr" role="row">
               <div
                  v-for="(column, i) in columns"
                  :key="i"
                  class="th"
                  :class="{'is-numeric': isNumeric(column), 'row-name': rowNames && i === 0}"
                  role="columnheader"
                  :title="column.title ?? (column.type ? `${column.name}\n${column.type}` : undefined)"
               >
                  <div>
                     <div class="table-column-title">
                        <span>{{ column.name }}</span>
                     </div>
                     <div
                        v-if="showTypes && column.type"
                        class="data-table-type table-column-title"
                        :class="dataTypeColors ? columnTypeClass(column.type) : ''"
                     >
                        {{ cutText(column.type, 30) }}
                     </div>
                  </div>
               </div>
            </div>
         </div>
         <div class="tbody" role="rowgroup">
            <div
               v-for="(row, i) in rows"
               :key="i"
               class="tr"
               role="row"
            >
               <div
                  v-for="(cell, j) in row.map(toCell)"
                  :key="j"
                  class="td p-0"
                  :class="{'is-numeric': isNumeric(columns[j]), 'row-name': rowNames && j === 0}"
                  :role="rowNames && j === 0 ? 'rowheader' : 'cell'"
                  :title="cell.title ?? cell.text ?? undefined"
               >
                  <span
                     class="cell-content"
                     :class="[cell.isQuiet ? 'is-quiet' : columnTypeClass(cell.type ?? columns[j].type), {'is-null': cell.text === null}]"
                  >{{ cutText(cell.text ?? '', 250) }}</span>
               </div>
            </div>
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { isNumericType } from 'common/libs/numericType';
import { storeToRefs } from 'pinia';
import { PropType } from 'vue';

import { useFilters } from '@/composables/useFilters';
import { columnTypeClass } from '@/libs/columnType';
import { DataTableCell, DataTableColumn } from '@/libs/dataTable';
import { useSettingsStore } from '@/stores/settings';

/** A few rows to read (previews, summaries), with the look of the results grid. Not virtualized: no long lists */
defineProps({
   /** Name for the screen readers */
   label: { type: String, required: true },
   columns: { type: Array as PropType<DataTableColumn[]>, required: true },
   /** Values in the order of the columns, null for NULL */
   rows: { type: Array as PropType<(string | null | DataTableCell)[][]>, required: true },
   /** Type of each column under its name */
   showTypes: { type: Boolean, default: false },
   /** The first column names the rows: it stays in sight when scrolling sideways */
   rowNames: { type: Boolean, default: false }
});

const { cutText } = useFilters();
const { dataTypeColors, numberAlignment } = storeToRefs(useSettingsStore());

const isNumeric = (column: DataTableColumn) => column.isNumeric ?? isNumericType(column.type);
const toCell = (cell: string | null | DataTableCell): DataTableCell => cell === null || typeof cell === 'string' ? { text: cell as string } : cell;
</script>

<style lang="scss">
.data-table {
  user-select: text;

  .tbody .tr {
    height: 23px; // As in the results
  }

  .table-column-title {
    display: flex;
  }

  .data-table-type {
    font-size: 0.6rem;
    font-weight: 400;
  }

  .cell-content.is-quiet {
    color: var(--text-muted);
    opacity: 0.8;
  }

  // As the row numbers of the results
  .table .row-name {
    position: sticky;
    left: 0;
    max-width: 240px;
    background-color: var(--grid-header-bg);
    font-weight: 700;

    &.td {
      z-index: 1;
    }

    &.th {
      z-index: 2;
    }
  }
}
</style>
