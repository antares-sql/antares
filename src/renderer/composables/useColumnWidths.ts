import { computed, onBeforeUnmount, Ref, ref, watch } from 'vue';

import { onTextSizeChange } from '@/composables/onTextSizeChange';
import { MAX_AUTO_WIDTH, naturalWidths, sampleItems, widestText } from '@/libs/columnWidths';

interface ColumnWidthsOptions<Column, Row> {
   table: Ref<HTMLElement>;
   wrapper: Ref<HTMLElement>;
   columns: Ref<Column[]>;
   rows: Ref<Row[]>;
   /** What tells a column from another: with the same columns the widths are kept */
   columnId: (column: Column) => unknown;
   /** Reader of the text drawn in the cells of a column, null if it has none */
   cellReader: (column: Column, index: number) => ((row: Row) => string) | null;
   /** Names of the hidden columns */
   hidden?: Ref<Set<string>>;
   /** Something else drawn in the titles: when it changes, the columns the user never resized are measured again */
   titleContent?: Ref<unknown>;
   /** Widest a column gets on its own. The last one, that can take the room left, stops at MAX_AUTO_WIDTH */
   maxAutoWidth?: number;
}

/**
 * Widths of the columns of a virtualized grid. The rows are rendered while scrolling: left to the browser, a column would
 * change width with the values in view. Each one gets a width from its title and the rows of the result, and keeps it:
 * new rows of the same columns (refresh, page, order) can only widen the ones the user never resized.
 */
export function useColumnWidths<Column, Row> ({
   table, wrapper, columns, rows, columnId, cellReader, hidden, titleContent, maxAutoWidth = MAX_AUTO_WIDTH
}: ColumnWidthsOptions<Column, Row>) {
   /** By position; missing until the column is measured (hidden columns and grids can't be) */
   const columnWidths: Ref<number[]> = ref([]);
   /** Columns resized by the user */
   const chosen: Ref<Set<number>> = ref(new Set());
   let columnNames: string = null;
   /** The columns already measured may need more room */
   let mayWiden = false;
   let context: CanvasRenderingContext2D = null;

   const headers = () => Array.from(table.value?.querySelectorAll<HTMLElement>('.th .column-resizable') ?? []);

   /** Font and padding of the cells: the rows aren't rendered yet when the first result arrives */
   const readCellStyle = () => {
      const cell = document.createElement('div');
      cell.className = 'td p-0';
      const content = cell.appendChild(document.createElement('span'));
      content.className = 'cell-content';
      table.value.appendChild(cell);
      const { fontStyle, fontWeight, fontSize, fontFamily, paddingLeft, paddingRight } = getComputedStyle(content);
      context ??= document.createElement('canvas').getContext('2d');
      context.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
      const padding = parseFloat(paddingLeft) + parseFloat(paddingRight) + 1;
      cell.remove();
      return padding;
   };

   /** Width of the content of a column in the given rows */
   const contentWidth = (index: number, from: Row[], padding: number, limit = Infinity) => {
      const textOf = cellReader(columns.value[index], index);
      if (!textOf) return 0;

      const texts = function * () {
         for (const row of from) yield textOf(row);
      };
      return Math.ceil(widestText(texts(), text => context.measureText(text).width, limit - padding) + padding);
   };

   const measure = () => {
      if (!columns.value.length || !table.value?.getClientRects().length) return;

      const names = JSON.stringify(columns.value.map(columnId));
      if (names !== columnNames) {
         columnNames = names;
         columnWidths.value = [];
         chosen.value.clear();
      }

      const elements = headers();
      const toMeasure = columns.value
         .map((_, index) => index)
         .filter(index => elements[index]?.getClientRects().length && !chosen.value.has(index) && (mayWiden || !columnWidths.value[index]));
      mayWiden = false;
      if (!toMeasure.length) return;

      const titles = naturalWidths(toMeasure.map(index => elements[index]));
      const sample = sampleItems(rows.value);
      const padding = readCellStyle();
      const widths = [...columnWidths.value];
      toMeasure.forEach((index, i) => {
         const limit = index === columns.value.length - 1 ? MAX_AUTO_WIDTH : maxAutoWidth;
         widths[index] = Math.max(widths[index] ?? 0, titles[i], contentWidth(index, sample, padding, limit));
      });
      columnWidths.value = widths;
   };

   /** To call when the rows come from the database again, not when a cell is edited */
   const fitNewResults = () => {
      mayWiden = true;
   };

   /** As wide as the title and all the loaded values of the column */
   const fitColumn = (index: number) => {
      const element = headers()[index];
      if (!element) return;
      setColumnWidth(index, Math.max(naturalWidths([element])[0], contentWidth(index, rows.value, readCellStyle())));
   };

   const setColumnWidth = (index: number, width: number) => {
      chosen.value.add(index);
      columnWidths.value[index] = width;
   };

   /** The last column has not been resized: a table can let it take the room left */
   const isLastAutomatic = computed(() => !chosen.value.has(columns.value.length - 1));

   // After the render and before the paint: the columns never show up with another width
   watch([rows, columns], measure, { flush: 'post' });
   watch(() => hidden?.value, () => {
      mayWiden = true; // The marker of the hidden columns takes room in the titles
      measure();
   }, { flush: 'post' });

   watch(() => titleContent?.value, () => {
      columnWidths.value = columnWidths.value.map((width, index) => chosen.value.has(index) ? width : undefined);
      measure();
   }, { flush: 'post' });

   // Results that arrive while the grid is hidden (another tab, the chart of a query) are measured when it shows up
   const observer = new ResizeObserver(measure);
   watch(wrapper, element => {
      observer.disconnect();
      if (element) observer.observe(element);
   }, { flush: 'post', immediate: true });
   onBeforeUnmount(() => observer.disconnect());

   onTextSizeChange(() => {
      chosen.value.clear();
      columnWidths.value = [];
      measure();
   });

   return { columnWidths, isLastAutomatic, setColumnWidth, fitColumn, fitNewResults };
}
