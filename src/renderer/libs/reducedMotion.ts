/**
 * Reduced motion: the setting (Settings > Appearance) overrides the system preference.
 * The result is the `data-reduced-motion` attribute of <html>: CSS checks it in place of
 * `@media (prefers-reduced-motion: reduce)`, scripts call isReducedMotion().
 */
export type ReduceMotion = 'system' | 'always' | 'never';

export const REDUCE_MOTION_MODES: ReduceMotion[] = ['system', 'always', 'never'];

export const isReduceMotion = (value: unknown): value is ReduceMotion =>
   REDUCE_MOTION_MODES.includes(value as ReduceMotion);

export const resolveReducedMotion = (mode: ReduceMotion, systemPrefersReduced: boolean) =>
   mode === 'always' || (mode === 'system' && systemPrefersReduced);

const ATTRIBUTE = 'data-reduced-motion';

let systemQuery: MediaQueryList = null;
let currentMode: ReduceMotion = 'system';

const apply = () => {
   document.documentElement.toggleAttribute(ATTRIBUTE, resolveReducedMotion(currentMode, systemQuery.matches));
};

/** Applies the setting, and from then on follows the system preference while it is 'system' */
export const applyReduceMotion = (mode: ReduceMotion) => {
   if (!systemQuery) {
      systemQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      systemQuery.addEventListener('change', apply);
   }
   currentMode = mode;
   apply();
};

export const isReducedMotion = () => document.documentElement.hasAttribute(ATTRIBUTE);
