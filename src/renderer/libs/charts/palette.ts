import { ThemeAppearance } from 'common/themes/theme';

/** Series colors of the built-in themes (same values as the scss themes): used when a token can't be read */
export const BUILT_IN_CHART_PALETTES: Record<ThemeAppearance, string[]> = {
   dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
   light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
};

/**
 * The eight series colors of the active theme. `read` returns a CSS variable (e.g. getComputedStyle(el).getPropertyValue):
 * themes override the built-in values as CSS variables on #wrapper
 */
export function readChartPalette (read: (name: string) => string, appearance: ThemeAppearance): string[] {
   return BUILT_IN_CHART_PALETTES[appearance].map((fallback, i) => read(`--chart-series-${i + 1}`)?.trim() || fallback);
}
