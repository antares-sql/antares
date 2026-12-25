/** Widest a column gets on its own: the user can widen it further */
export const MAX_AUTO_WIDTH = 200;
/** Narrowest a column can be dragged to */
export const MIN_WIDTH = 30;
/** Rows read to choose the first width of the columns: reading them all would slow down large results */
export const SAMPLE_ROWS = 1000;

/** At most `max` items, evenly spaced from the first to the last */
export const sampleItems = <T>(items: T[], max = SAMPLE_ROWS): T[] => {
   if (items.length <= max) return items;
   if (max < 2) return items.slice(0, max);
   return Array.from({ length: max }, (_, i) => items[Math.round(i * (items.length - 1) / (max - 1))]);
};

/** Width of the widest text, not measured further once it reaches `limit` */
export const widestText = (texts: Iterable<string>, measure: (text: string) => number, limit = Infinity): number => {
   const measured = new Set<string>();
   let widest = 0;
   for (const original of texts) {
      const text = original.replace(/\s+/g, ' '); // As drawn by `white-space: nowrap`
      if (measured.has(text)) continue;
      measured.add(text);
      widest = Math.max(widest, measure(text));
      if (widest >= limit) return limit;
   }
   return widest;
};

/** Width of a column while its border is dragged by `delta` pixels to the right */
export const draggedWidth = (start: number, delta: number, isRtl: boolean) => Math.max(MIN_WIDTH, Math.round(start + (isRtl ? -delta : delta)));

/** Widths of the elements on their content alone, whatever the current ones */
export const naturalWidths = (elements: HTMLElement[]): number[] => {
   const previous = elements.map(({ style }) => [style.width, style.minWidth]);
   for (const { style } of elements) {
      style.width = 'max-content';
      style.minWidth = '0';
   }
   const widths = elements.map(element => Math.ceil(element.getBoundingClientRect().width));
   elements.forEach(({ style }, i) => ([style.width, style.minWidth] = previous[i]));
   return widths;
};
