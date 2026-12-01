import { describe, expect, it } from 'vitest';

import { renderAgentMarkdown } from '../../../src/renderer/libs/ai/agentMarkdown';

describe('agent markdown', () => {
   it('renders basic markdown', () => {
      expect(renderAgentMarkdown('**bold** and `code`')).toContain('<strong>bold</strong>');
   });

   it('escapes raw html', () => {
      const html = renderAgentMarkdown('Hi <img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\n<div onclick="x()">d</div>');
      expect(html).not.toMatch(/<(img|script|div)[\s>]/i);
      expect(html).not.toMatch(/<[^>]*\son\w+=/i);
      expect(html).toContain('&lt;img');
   });

   it('drops javascript links', () => {
      const html = renderAgentMarkdown('[x](javascript:alert(1)) [y](data:text/html,hi) [z](file:///etc/passwd)');
      expect(html).not.toContain('href');
      expect(html).toContain('x');
   });

   it('keeps https links as external', () => {
      const html = renderAgentMarkdown('[docs](https://example.com/a?b=1&c="2")');
      expect(html).toContain('data-external');
      expect(html).toContain('href="https://example.com/a?b=1&amp;c=%222%22"');
   });

   it('renders images as alt text', () => {
      const html = renderAgentMarkdown('![a chart](https://evil.example/track.png)');
      expect(html).not.toContain('<img');
      expect(html).toContain('a chart');
   });

   it('highlights sql blocks', () => {
      const html = renderAgentMarkdown('```sql\nSELECT id FROM users;\n```', 'pg');
      expect(html).toContain('sql-hl-');
      expect(html).toContain('<pre');
   });

   it('escapes other code blocks', () => {
      const html = renderAgentMarkdown('```html\n<b>x</b>\n```');
      expect(html).toContain('&lt;b&gt;');
      expect(html).not.toContain('<b>');
   });

   it('does not touch the global marked instance', async () => {
      const { marked } = await import('marked');
      renderAgentMarkdown('x');
      expect(marked('<b>raw</b>')).toContain('<b>raw</b>');
   });
});
