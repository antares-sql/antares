/** What a virtual list needs to know to choose the items to render. Heights in pixels, the items all have the same one */
export interface VirtualView {
   scrollTop: number;
   visibleHeight: number;
   itemHeight: number;
   count: number;
   /** Items rendered beyond each edge of the visible area */
   offset: number;
}

/** Rendered items: from `first` up to `last`, excluded */
export interface VirtualWindow {
   first: number;
   last: number;
}

const visibleRange = ({ scrollTop, visibleHeight, itemHeight, count }: VirtualView): VirtualWindow => {
   const visibleCount = Math.ceil(visibleHeight / itemHeight);
   // A list that got shorter can still be scrolled beyond its end
   const first = Math.min(Math.floor((scrollTop || 0) / itemHeight), Math.max(0, count - visibleCount));
   return { first, last: Math.min(count, first + visibleCount + 1) };
};

/** Items to render around the visible ones */
export const virtualWindow = (view: VirtualView): VirtualWindow => {
   const { first, last } = visibleRange(view);
   return { first: Math.max(0, first - view.offset), last: Math.min(view.count, last + view.offset) };
};

/**
 * The scroll got near an edge of the rendered items: time to render others. A third of the offset is kept as margin,
 * so a slow scroll renders once every several items instead of at each one.
 */
export const needsNewWindow = (rendered: VirtualWindow, view: VirtualView): boolean => {
   const { first, last } = visibleRange(view);
   const margin = Math.floor(view.offset / 3);
   return Math.max(0, first - margin) < rendered.first || Math.min(view.count, last + margin) > rendered.last;
};

/** None of the visible items is rendered: the list jumped, it didn't just scroll */
export const isOutOfWindow = (rendered: VirtualWindow, view: VirtualView): boolean => {
   const { first, last } = visibleRange(view);
   return last <= rendered.first || first >= rendered.last;
};
