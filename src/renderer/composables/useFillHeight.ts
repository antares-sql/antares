import { onBeforeUnmount, Ref, unref, watch } from 'vue';

type FillTarget = HTMLElement | { $el: HTMLElement } | null | undefined;

interface FillHeightOptions {
   /** Lowest height reported */
   min?: number;
}

/**
 * Height left to an element down to the bottom of its tab pane, measured again whenever the layout
 * changes, not on given events: window, console, tab groups (split, divider, tab bars), contents above
 * the element (toolbars that wrap, forms that grow) and the pane being shown again.
 *
 * The pane fills its grid cell (above the console), so its size follows everything outside the tab;
 * the contents of the pane grow or shrink whenever something inside the tab moves the element.
 * Outside a tab pane the bottom is the one of the window above the footer.
 *
 * `onHeight` runs when the height changes; `refresh()` measures and reports it again anyway
 * (e.g. after something that doesn't change the layout but resets what the height is used for).
 */
export function useFillHeight (target: Ref<FillTarget>, onHeight: (height: number) => void, options: FillHeightOptions = {}) {
   let observer: ResizeObserver = null;
   let frame: number = null;
   let lastHeight: number = null;

   const element = (): HTMLElement => {
      const value = unref(target);
      if (!value) return null;
      return value instanceof HTMLElement ? value : value.$el;
   };

   const measure = (force = false) => {
      const el = element();
      // Hidden (its tab, or the element itself): measured again when it shows up
      if (!el?.isConnected || !el.getClientRects().length) return;

      const pane = el.closest<HTMLElement>('.workspace-tab-pane');
      const bottom = pane
         ? pane.getBoundingClientRect().bottom
         : window.innerHeight - (document.getElementById('footer')?.offsetHeight || 0);
      // A pane scrolled down (contents taller than it, e.g. a chart at its lowest height) doesn't
      // move the element's place in the pane: measured as if scrolled to the top
      const top = el.getBoundingClientRect().top + (pane?.scrollTop ?? 0);
      const height = Math.max(options.min ?? 0, Math.floor(bottom - top));

      if (force || height !== lastHeight) {
         lastHeight = height;
         onHeight(height);
      }
   };

   // Once per frame: changing the height inside the observer callback would loop it
   const schedule = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
         frame = null;
         measure();
      });
   };

   const disconnect = () => {
      observer?.disconnect();
      observer = null;
      window.removeEventListener('resize', schedule);
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
   };

   const connect = (el: HTMLElement) => {
      disconnect();
      if (!el) return;
      observer = new ResizeObserver(schedule);
      observer.observe(el);

      const pane = el.closest<HTMLElement>('.workspace-tab-pane');
      if (pane) {
         observer.observe(pane);
         for (const child of Array.from(pane.children)) observer.observe(child);
      }
      else
         window.addEventListener('resize', schedule);
   };

   watch(() => element(), el => connect(el), { flush: 'post', immediate: true });

   onBeforeUnmount(disconnect);

   return {
      /** Measures now and reports the height even if unchanged */
      refresh: () => measure(true)
   };
}
