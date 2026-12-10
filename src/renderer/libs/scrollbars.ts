/**
 * Scrollbars that show up only on the active scroll area, like in VS Code: the areas under the pointer
 * and the ones scrolling (also with the keyboard), which keep them for a moment after the scroll stops.
 * The styles (`::-webkit-scrollbar-*` in themes/_theme-rules.scss) read the `scrollbar-visible` class and
 * the inline `--scrollbar-opacity`: Chromium doesn't repaint those pseudo-elements when only `:hover`
 * changes, nor during a CSS transition, but it does when the element's class or inline style changes.
 * So the fade is animated here, frame by frame.
 */
const VISIBLE = 'scrollbar-visible';
const OPACITY = '--scrollbar-opacity';
const SCROLL_LINGER = 800;
const FADE_IN = 100;
const FADE_OUT = 400;

const hovered = new Set<Element>();
const scrolling = new Map<Element, ReturnType<typeof setTimeout>>();
const opacities = new Map<HTMLElement, number>(); // Elements showing a scrollbar, also while fading out
let pressed = false;
let frame = 0;
let lastTime = 0;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const isWanted = (el: Element) => hovered.has(el) || scrolling.has(el);

const setOpacity = (el: HTMLElement, value: number) => {
   if (value > 0) {
      opacities.set(el, value);
      el.style.setProperty(OPACITY, String(value));
      el.classList.add(VISIBLE);
   }
   else {
      opacities.delete(el);
      el.style.removeProperty(OPACITY);
      el.classList.remove(VISIBLE);
   }
};

const step = (time: number) => {
   const elapsed = time - lastTime;
   lastTime = time;
   frame = 0;

   for (const [el, current] of opacities) {
      if (!el.isConnected) {
         opacities.delete(el);
         continue;
      }
      const target = isWanted(el) ? 1 : 0;
      if (current === target) continue;
      const next = target > current
         ? Math.min(1, current + elapsed / FADE_IN)
         : Math.max(0, current - elapsed / FADE_OUT);
      setOpacity(el, next);
   }

   if ([...opacities].some(([el, value]) => value !== (isWanted(el) ? 1 : 0)))
      frame = requestAnimationFrame(step);
};

const update = (el: Element) => {
   if (!(el instanceof HTMLElement)) return;
   const target = isWanted(el) ? 1 : 0;
   const current = opacities.get(el) ?? 0;
   if (current === target) return;

   if (reducedMotion.matches) {
      setOpacity(el, target);
      return;
   }

   // Start from a value just above 0, so the element is tracked while fading in
   if (!current) setOpacity(el, 0.01);
   if (!frame) {
      lastTime = performance.now();
      frame = requestAnimationFrame(step);
   }
};

const isScrollable = (el: Element) => {
   const overflows = el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth;
   if (!overflows) return false;
   const { overflowX, overflowY } = getComputedStyle(el);
   return /auto|scroll|overlay/.test(overflowX + overflowY);
};

const hoverFrom = (target: EventTarget | null) => {
   const next = new Set<Element>();
   for (let el = target instanceof Element ? target : null; el; el = el.parentElement)
      if (isScrollable(el)) next.add(el);

   const changed = [...hovered, ...next];
   hovered.clear();
   next.forEach(el => hovered.add(el));
   changed.forEach(update);
};

export const installScrollbars = () => {
   document.addEventListener('pointerover', (e) => {
      // While dragging a thumb the pointer can leave its area: keep the scrollbar until the release
      if (!pressed) hoverFrom(e.target);
   }, true);

   document.addEventListener('pointerdown', () => {
      pressed = true;
   }, true);

   document.addEventListener('pointerup', (e) => {
      pressed = false;
      hoverFrom(document.elementFromPoint(e.clientX, e.clientY));
   }, true);

   document.documentElement.addEventListener('pointerleave', () => {
      if (!pressed) hoverFrom(null);
   });

   document.addEventListener('scroll', (e) => {
      const el = e.target instanceof Element ? e.target : document.scrollingElement;
      if (!el) return;
      clearTimeout(scrolling.get(el));
      scrolling.set(el, setTimeout(() => {
         scrolling.delete(el);
         update(el);
      }, SCROLL_LINGER));
      update(el);
   }, { capture: true, passive: true });
};
