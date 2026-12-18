/** Smallest thumb that can still be grabbed, in pixels */
export const MIN_THUMB = 32;

interface ScrollMetrics {
   scrollWidth: number;
   clientWidth: number;
   /** Negative in right-to-left layouts */
   scrollLeft: number;
}

/**
 * Size of the thumb of an overlay scrollbar and its offset from the start edge (the right one in RTL),
 * in pixels. `null` when everything fits.
 */
export const scrollThumb = ({ scrollWidth, clientWidth, scrollLeft }: ScrollMetrics): { size: number; offset: number } | null => {
   const scrollable = scrollWidth - clientWidth;
   // Rounded sizes can differ by a pixel without anything to scroll
   if (scrollable <= 1 || clientWidth <= 0) return null;

   const size = Math.min(clientWidth, Math.max(MIN_THUMB, clientWidth * clientWidth / scrollWidth));
   const progress = Math.min(1, Math.abs(scrollLeft) / scrollable);
   return { size, offset: progress * (clientWidth - size) };
};

/** Change of scrollLeft for a thumb dragged by `delta` pixels (the same direction in LTR and RTL) */
export const thumbDragScroll = (delta: number, { scrollWidth, clientWidth }: ScrollMetrics): number => {
   const thumb = scrollThumb({ scrollWidth, clientWidth, scrollLeft: 0 });
   if (!thumb || thumb.size >= clientWidth) return 0;
   return delta * (scrollWidth - clientWidth) / (clientWidth - thumb.size);
};
