import { describe, expect, it } from 'vitest';

import { editorFontFamily, isFontMode, isMonospaceFamily, quoteFontFamily, uiFontFamily } from '@/libs/fonts';

describe('uiFontFamily', () => {
   it('keeps the bundled font by default', () => {
      expect(uiFontFamily('default', 'Atkinson Hyperlegible')).toBeNull();
   });

   it('uses the system font stack', () => {
      expect(uiFontFamily('system', '')).toMatch(/^system-ui,/);
   });

   it('puts the custom font before the bundled one', () => {
      expect(uiFontFamily('custom', ' OpenDyslexic ')).toBe('"OpenDyslexic", "Source Sans 3", system-ui, sans-serif');
   });

   it('falls back to the bundled font while no custom font is chosen', () => {
      expect(uiFontFamily('custom', '  ')).toBeNull();
   });
});

describe('editorFontFamily', () => {
   it('keeps the bundled font by default', () => {
      expect(editorFontFamily('default', 'Fira Code')).toBeNull();
   });

   it('ends the system stack with the generic monospace', () => {
      expect(editorFontFamily('system', '')).toMatch(/, monospace$/);
   });

   it('puts the custom font before the bundled one', () => {
      expect(editorFontFamily('custom', 'Fira Code')).toBe('"Fira Code", "Source Code Pro", monospace');
   });
});

describe('isMonospaceFamily', () => {
   const contextWith = (widths: Record<string, number>) => ({
      font: '',
      measureText: (char: string) => ({ width: widths[char] ?? 0 })
   }) as unknown as CanvasRenderingContext2D;

   it('accepts characters of the same width', () => {
      expect(isMonospaceFamily(contextWith({ i: 60, W: 60, m: 60, '.': 60, 0: 60 }), 'Mono')).toBe(true);
   });

   it('rejects characters of different widths', () => {
      expect(isMonospaceFamily(contextWith({ i: 22, W: 94, m: 83, '.': 25, 0: 55 }), 'Sans')).toBe(false);
   });
});

describe('quoteFontFamily', () => {
   it('escapes quotes and backslashes', () => {
      expect(quoteFontFamily('My "Font"\\x')).toBe('"My \\"Font\\"\\\\x"');
   });
});

describe('isFontMode', () => {
   it('accepts only the offered modes', () => {
      expect(['default', 'system', 'custom'].every(isFontMode)).toBe(true);
      expect(isFontMode('Arial')).toBe(false);
   });
});
