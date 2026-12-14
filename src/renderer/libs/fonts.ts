/**
 * Interface and code editor fonts (Settings > Appearance): the bundled one (Source Sans 3, Source Code Pro),
 * the system one, or a font installed on the system chosen by the user.
 * - Interface: `--ui-font-family` on <html>, used by the body while <html> has `data-ui-font`
 *   (scss/_fonts.scss); without it the body keeps the bundled font.
 * - Code editor: `--editor-font-family` on <html>, over the bundled default set on :root (scss/_fonts.scss).
 */
export type FontMode = 'default' | 'system' | 'custom';

export const FONT_MODES: FontMode[] = ['default', 'system', 'custom'];

export const isFontMode = (value: unknown): value is FontMode => FONT_MODES.includes(value as FontMode);

const UI_SYSTEM_STACK = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
/** After a custom font: the bundled one, for the characters the custom font lacks */
const UI_CUSTOM_FALLBACK = '"Source Sans 3", system-ui, sans-serif';

// Chromium has no ui-monospace: the usual code font of Windows and macOS, then the generic
// monospace, which on Linux is the one chosen in the desktop settings (fontconfig)
const EDITOR_SYSTEM_STACK = 'Consolas, "SF Mono", Menlo, monospace';
const EDITOR_CUSTOM_FALLBACK = '"Source Code Pro", monospace';

/** A font family name as a CSS string */
export const quoteFontFamily = (family: string) => `"${family.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

const fontFamily = (mode: FontMode, customFamily: string, systemStack: string, customFallback: string) => {
   if (mode === 'system') return systemStack;
   if (mode === 'custom' && customFamily?.trim()) return `${quoteFontFamily(customFamily.trim())}, ${customFallback}`;
   return null;
};

/** The font-family of the interface, null for the bundled font */
export const uiFontFamily = (mode: FontMode, customFamily: string): string | null =>
   fontFamily(mode, customFamily, UI_SYSTEM_STACK, UI_CUSTOM_FALLBACK);

/** The font-family of the code editors, null for the bundled font */
export const editorFontFamily = (mode: FontMode, customFamily: string): string | null =>
   fontFamily(mode, customFamily, EDITOR_SYSTEM_STACK, EDITOR_CUSTOM_FALLBACK);

const setVariable = (name: string, value: string | null) => {
   const style = document.documentElement.style;
   if (value) style.setProperty(name, value);
   else style.removeProperty(name);
};

export const applyUiFont = (mode: FontMode, customFamily: string) => {
   const family = uiFontFamily(mode, customFamily);
   setVariable('--ui-font-family', family);
   document.documentElement.toggleAttribute('data-ui-font', !!family);
};

export const applyEditorFont = (mode: FontMode, customFamily: string) => {
   setVariable('--editor-font-family', editorFontFamily(mode, customFamily));
};

interface LocalFontData { family: string }

const queryFamilies = async (): Promise<string[] | null> => {
   const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
   if (typeof query !== 'function') return null;
   try {
      const fonts: LocalFontData[] = await query.call(window);
      const families = [...new Set(fonts.map(font => font.family))].sort((a, b) => a.localeCompare(b));
      return families.length ? families : null;
   }
   catch {
      return null;
   }
};

/**
 * A family is monospace if very different characters are as wide. A family without Latin letters
 * fails: the browser draws them with a proportional fallback font.
 */
export const isMonospaceFamily = (context: CanvasRenderingContext2D, family: string) => {
   context.font = `100px ${quoteFontFamily(family)}, serif`;
   const widths = ['i', 'W', 'm', '.', '0'].map(char => context.measureText(char).width);
   return widths[0] > 0 && widths.every(width => Math.abs(width - widths[0]) < 0.01);
};

let allFamilies: Promise<string[] | null> = null;
let monospaceFamilies: Promise<string[] | null> = null;

/**
 * Families of the fonts installed on the system (Local Font Access API, granted by Electron while
 * main sets no permission handler), sorted, read once. Null when the API is missing or refused:
 * the user then types the name.
 */
export const listLocalFontFamilies = (monospace = false): Promise<string[] | null> => {
   if (!allFamilies) allFamilies = queryFamilies();
   if (!monospace) return allFamilies;

   if (!monospaceFamilies) {
      monospaceFamilies = allFamilies.then(families => {
         if (!families) return null;
         const context = document.createElement('canvas').getContext('2d');
         return families.filter(family => isMonospaceFamily(context, family));
      });
   }
   return monospaceFamilies;
};
