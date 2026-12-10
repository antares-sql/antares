// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { sanitizeHtml, sanitizeSvg, sanitizeSvgBase64 } from '@/libs/sanitize';

describe('sanitizeSvg', () => {
   it('keeps a normal icon (shapes, gradients, currentColor)', () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>' +
         '<path d="M0 0h24v24H0z" fill="url(#g)"/><circle cx="12" cy="12" r="4" fill="currentColor"/></svg>';
      const clean = sanitizeSvg(svg);
      expect(clean).toContain('<path d="M0 0h24v24H0z" fill="url(#g)"');
      expect(clean).toContain('fill="currentColor"');
      expect(clean).toContain('linearGradient');
   });

   it('removes event handlers, scripts and foreign content', () => {
      const svg = '<svg onload="alert(1)"><script>alert(2)</script><image href="x" onerror="require(\'child_process\')"/>' +
         '<foreignObject><img src="x" onerror="alert(3)"></foreignObject><a href="javascript:alert(4)"><path d="M0 0"/></a></svg>';
      const clean = sanitizeSvg(svg);
      expect(clean).not.toMatch(/onload|onerror|<script|foreignObject|javascript:|child_process/i);
      expect(clean).toContain('<path d="M0 0"');
   });

   it('returns an empty string when no svg is left', () => {
      expect(sanitizeSvg('<img src=x onerror=alert(1)>')).toBe('');
      expect(sanitizeSvg('')).toBe('');
   });

   it('sanitizes the base64 of a custom icon', () => {
      const base64 = Buffer.from('<svg onload="alert(1)"><path d="M1 1"/></svg>').toString('base64');
      const svg = Buffer.from(sanitizeSvgBase64(base64), 'base64').toString('utf-8');
      expect(svg).not.toContain('onload');
      expect(svg).toContain('<path d="M1 1"');
   });
});

describe('sanitizeHtml', () => {
   it('keeps markdown output and link targets, drops handlers and scripts', () => {
      const html = '<h3>New</h3><ul><li><a class="changelog-link" href="https://example.com" target="_blank">x</a></li></ul>' +
         '<img src="x" onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">y</a>';
      const clean = sanitizeHtml(html);
      expect(clean).toContain('<h3>New</h3>');
      expect(clean).toContain('<a class="changelog-link" href="https://example.com" target="_blank">x</a>');
      expect(clean).not.toMatch(/onerror|<script|javascript:/i);
   });
});
