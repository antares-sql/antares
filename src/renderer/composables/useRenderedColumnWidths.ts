import { Ref, ref, watch } from 'vue';

import { onTextSizeChange } from '@/composables/onTextSizeChange';
import { naturalWidths } from '@/libs/columnWidths';

interface RenderedColumnWidthsOptions {
   table: Ref<HTMLElement>;
   /** Names of the resizable columns, in order: other columns start again from automatic widths */
   columns: Ref<string[]>;
}

/**
 * Widths of the columns of a table that renders all its rows, as the editors of a structure (long and virtualized
 * tables: useColumnWidths). The browser sizes them on the content until the user resizes one: from then on every column
 * keeps its width, so that only the resized one changes. The table needs the class `fixed-columns` while `isFixed`.
 */
export function useRenderedColumnWidths ({ table, columns }: RenderedColumnWidthsOptions) {
   const columnWidths: Ref<Record<string, number>> = ref({});
   const isFixed = ref(false);

   const headerOf = (column: string) =>
      table.value.querySelectorAll<HTMLElement>('.th > .column-resizable')[columns.value.indexOf(column)];

   const reset = () => {
      columnWidths.value = {};
      isFixed.value = false;
   };

   const setColumnWidth = (column: string, width: number) => {
      if (!isFixed.value) {
         columnWidths.value = Object.fromEntries(columns.value.map(name => [name, headerOf(name).getBoundingClientRect().width]));
         isFixed.value = true;
      }
      columnWidths.value[column] = width;
   };

   /** As wide as the title and all the values of the column */
   const fitColumn = (column: string) => {
      const header = headerOf(column);
      const position = Array.from(header.closest('.tr').children).indexOf(header.closest('.th'));
      const cells = Array.from(table.value.querySelectorAll('.tbody > .tr'))
         .map(row => row.children[position]?.querySelector<HTMLElement>(':scope > .cell-content'))
         .filter(Boolean);
      setColumnWidth(column, naturalWidths([header, ...cells]).reduce((widest, width) => Math.max(widest, width), 0));
   };

   watch(() => columns.value.join(), reset);
   onTextSizeChange(reset);

   return { columnWidths, isFixed, setColumnWidth, fitColumn };
}
