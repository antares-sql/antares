/**
 * Interface font (Settings > Appearance): the bundled Source Sans 3, the system font, or a font
 * installed on the system chosen by the user. Applied as the `--ui-font-family` variable of <html>, which
 * the body uses while <html> has `data-ui-font` (scss/_fonts.scss): without it the body keeps the bundled font.
 */
export type UiFont = 'default' | 'system' | 'custom';

export const UI_FONTS: UiFont[] = ['default', 'system', 'custom'];

export const isUiFont = (value: unknown): value is UiFont => UI_FONTS.includes(value as UiFont);

const SYSTEM_STACK = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
/** After a custom font: the bundled one, for the characters the custom font lacks */
const CUSTOM_FALLBACK = '"Source Sans 3", system-ui, sans-serif';

/** A font family name as a CSS string */
export const quoteFontFamily = (family: string) => `"${family.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** The font-family of the interface, null for the bundled font */
export const uiFontFamily = (mode: UiFont, customFamily: string): string | null => {
   if (mode === 'system') return SYSTEM_STACK;
   if (mode === 'custom' && customFamily?.trim()) return `${quoteFontFamily(customFamily.trim())}, ${CUSTOM_FALLBACK}`;
   return null;
};

export const applyUiFont = (mode: UiFont, customFamily: string) => {
   const family = uiFontFamily(mode, customFamily);
   const root = document.documentElement;
   if (family) root.style.setProperty('--ui-font-family', family);
   else root.style.removeProperty('--ui-font-family');
   root.toggleAttribute('data-ui-font', !!family);
};

interface LocalFontData { family: string }

/**
 * Families of the fonts installed on the system (Local Font Access API, granted by Electron while
 * main sets no permission handler), sorted. Null when the API is missing or refused: the user then
 * types the name.
 */
export const listLocalFontFamilies = async (): Promise<string[] | null> => {
   const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
   if (typeof query !== 'function') return null;
   try {
      const fonts: LocalFontData[] = await query.call(window);
      return [...new Set(fonts.map(font => font.family))].sort((a, b) => a.localeCompare(b));
   }
   catch {
      return null;
   }
};
