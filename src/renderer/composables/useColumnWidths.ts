import { TableField } from 'common/interfaces/antares';
import { storeToRefs } from 'pinia';
import { onBeforeUnmount, Ref, ref, watch } from 'vue';

import { cellText } from '@/libs/cellText';
import { draggedWidth, MAX_AUTO_WIDTH, sampleItems, widestText } from '@/libs/columnWidths';
import { useSettingsStore } from '@/stores/settings';

interface ColumnWidthsOptions {
   table: Ref<HTMLElement>;
   wrapper: Ref<HTMLElement>;
   fields: Ref<TableField[]>;
   /** Field of each key of the rows */
   fieldsByKey: Ref<Record<string, TableField>>;
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   rows: Ref<any[]>;
   /** Names of the hidden columns */
   hidden: Ref<Set<string>>;
}

/**
 * Widths of the columns of a results grid. The rows are rendered while scrolling: left to the browser, a column would
 * change width with the values in view. Each one gets a width from its title and the rows of the result, and keeps it:
 * new rows of the same columns (refresh, page, order) can only widen the ones the user never resized.
 */
export function useColumnWidths ({ table, wrapper, fields, fieldsByKey, rows, hidden }: ColumnWidthsOptions) {
   /** By position; missing until the column is measured (hidden columns and grids can't be) */
   const columnWidths: Ref<number[]> = ref([]);
   const resizedColumn: Ref<number> = ref(null);
   /** Columns resized by the user */
   const chosen = new Set<number>();
   let columnNames: string = null;
   /** The columns already measured may need more room */
   let mayWiden = false;
   let context: CanvasRenderingContext2D = null;

   const headers = () => Array.from(table.value?.querySelectorAll<HTMLElement>('.th .column-resizable') ?? []);

   const keyOf = (index: number) => {
      const keys = Object.keys(fieldsByKey.value);
      const field = fields.value[index];
      return fieldsByKey.value[keys[index]] === field ? keys[index] : keys.find(key => fieldsByKey.value[key] === field);
   };

   /** Width of the title alone, whatever the current one */
   const titleWidths = (elements: HTMLElement[]) => {
      const previous = elements.map(({ style }) => [style.width, style.minWidth]);
      for (const { style } of elements) {
         style.width = 'max-content';
         style.minWidth = '0';
      }
      const widths = elements.map(element => Math.ceil(element.getBoundingClientRect().width));
      elements.forEach(({ style }, i) => ([style.width, style.minWidth] = previous[i]));
      return widths;
   };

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
   const contentWidth = (index: number, from: Record<string, unknown>[], padding: number, limit = Infinity) => {
      const key = keyOf(index);
      const field = fields.value[index];
      if (!key || !field) return 0;

      const texts = function * () {
         for (const row of from) yield cellText(row[key], field);
      };
      return Math.ceil(widestText(texts(), text => context.measureText(text).width, limit - padding) + padding);
   };

   const measure = () => {
      if (!fields.value.length || !table.value?.getClientRects().length) return;

      const names = JSON.stringify(fields.value.map(field => [field.schema, field.table, field.name, field.alias]));
      if (names !== columnNames) {
         columnNames = names;
         columnWidths.value = [];
         chosen.clear();
      }

      const elements = headers();
      const toMeasure = fields.value
         .map((_, index) => index)
         .filter(index => elements[index]?.getClientRects().length && !chosen.has(index) && (mayWiden || !columnWidths.value[index]));
      mayWiden = false;
      if (!toMeasure.length) return;

      const titles = titleWidths(toMeasure.map(index => elements[index]));
      const sample = sampleItems(rows.value);
      const padding = readCellStyle();
      const widths = [...columnWidths.value];
      toMeasure.forEach((index, i) => {
         widths[index] = Math.max(widths[index] ?? 0, titles[i], contentWidth(index, sample, padding, MAX_AUTO_WIDTH));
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
      chosen.add(index);
      columnWidths.value[index] = Math.max(titleWidths([element])[0], contentWidth(index, rows.value, readCellStyle()));
   };

   const startResize = (event: PointerEvent, index: number) => {
      if (event.button !== 0) return;
      const handle = event.currentTarget as HTMLElement;
      const start = headers()[index].getBoundingClientRect().width;
      const isRtl = document.documentElement.dir === 'rtl';
      handle.setPointerCapture(event.pointerId);
      resizedColumn.value = index;

      const move = ({ clientX }: PointerEvent) => {
         if (clientX === event.clientX && !chosen.has(index)) return;
         chosen.add(index);
         columnWidths.value[index] = draggedWidth(start, clientX - event.clientX, isRtl);
      };
      const stop = () => {
         resizedColumn.value = null;
         handle.removeEventListener('pointermove', move);
         handle.removeEventListener('lostpointercapture', stop);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('lostpointercapture', stop);
   };

   // After the render and before the paint: the columns never show up with another width
   watch([rows, fields], measure, { flush: 'post' });
   watch(hidden, () => {
      mayWiden = true; // The marker of the hidden columns takes room in the titles
      measure();
   }, { flush: 'post' });

   // Results that arrive while the grid is hidden (another tab, the chart of a query) are measured when it shows up
   const observer = new ResizeObserver(measure);
   watch(wrapper, element => {
      observer.disconnect();
      if (element) observer.observe(element);
   }, { flush: 'post', immediate: true });
   onBeforeUnmount(() => observer.disconnect());

   // Another text size: every width is out of scale
   const { uiFontSize, uiFont, uiFontCustom } = storeToRefs(useSettingsStore());
   watch([uiFontSize, uiFont, uiFontCustom], () => requestAnimationFrame(() => {
      chosen.clear();
      columnWidths.value = [];
      measure();
   }));

   return { columnWidths, resizedColumn, startResize, fitColumn, fitNewResults };
}
