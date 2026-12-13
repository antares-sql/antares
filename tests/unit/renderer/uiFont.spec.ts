import { describe, expect, it } from 'vitest';

import { isUiFont, quoteFontFamily, uiFontFamily } from '@/libs/uiFont';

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

describe('quoteFontFamily', () => {
   it('escapes quotes and backslashes', () => {
      expect(quoteFontFamily('My "Font"\\x')).toBe('"My \\"Font\\"\\\\x"');
   });
});

describe('isUiFont', () => {
   it('accepts only the offered modes', () => {
      expect(['default', 'system', 'custom'].every(isUiFont)).toBe(true);
      expect(isUiFont('Arial')).toBe(false);
   });
});
