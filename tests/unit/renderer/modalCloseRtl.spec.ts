import fs = require('fs');
import path = require('path');
import { describe, expect, it } from 'vitest';

const mainScss = fs.readFileSync(
   path.resolve(__dirname, '../../../src/renderer/scss/main.scss'),
   'utf8'
);

describe('RTL modal close buttons', () => {
   it('centers the X inside a padded flex button in modal headers', () => {
      expect(mainScss).toContain('> .btn-clear {');
      expect(mainScss).toContain('display: inline-flex');
      expect(mainScss).toContain('align-items: center');
      expect(mainScss).toContain('justify-content: center');
      expect(mainScss).toContain('padding: $unit-h');
      const rtlRule = mainScss.match(/\[dir="rtl"\]\s+\.modal \.modal-header > \.btn-clear\s*\{([^}]*)\}/);
      expect(rtlRule?.[1]).toContain('margin-inline-end: $unit-1');
      expect(mainScss.match(/> \.btn-clear\s*\{([^}]*)\}/)?.[1]).not.toContain('margin-inline-end');
   });
});
