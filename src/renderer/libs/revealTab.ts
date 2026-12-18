interface Span {
   left: number;
   right: number;
}

/** Room left beside the tab brought into sight, so the tab next to it peeks out */
const MARGIN = 24;

/**
 * How far a scrolling tab bar must scroll (added to its scrollLeft, which moves the view the same way in
 * both directions) to bring a tab into sight. `covers` are the elements fixed over the edges of the bar
 * (the tools menu, the new tab button), whose part doesn't count as in sight.
 */
export const revealDelta = (bar: Span, tab: Span, covers: Span[] = []): number => {
   let { left, right } = bar;
   for (const cover of covers) {
      if (cover.right <= cover.left) continue;
      if (cover.left <= left + 1 && cover.right > left) left = cover.right;
      else if (cover.right >= right - 1 && cover.left < right) right = cover.left;
   }

   if (tab.left < left || tab.right - tab.left > right - left) return tab.left - left - MARGIN;
   if (tab.right > right) return tab.right - right + MARGIN;
   return 0;
};

/** Scrolls the bar so its tab with this uid is in sight */
export const revealTab = (bar: HTMLElement, uid: string) => {
   if (bar.scrollWidth <= bar.clientWidth) return;
   const tab = bar.querySelector(`[data-tab-uid="${CSS.escape(uid)}"]`);
   if (!tab) return;

   const covers = [...bar.querySelectorAll('.tools-dropdown, .tab-add-item')].map(el => el.getBoundingClientRect());
   const delta = revealDelta(bar.getBoundingClientRect(), tab.getBoundingClientRect(), covers);
   if (delta) bar.scrollLeft += delta;
};
