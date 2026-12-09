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

describe('math in agent markdown', () => {
   const math = (md: string) => renderAgentMarkdown(md).replace(/^<p>|<\/p>\n$/g, '');

   it('turns LaTeX symbols into text', () => {
      expect(math('users $\\leftrightarrow$ orders')).toBe('users <span class="ai-math">↔</span> orders');
      expect(math('$a \\leq b \\times c$')).toBe('<span class="ai-math">a ≤ b × c</span>');
      expect(math('\\(\\alpha \\to \\beta\\)')).toBe('<span class="ai-math">α → β</span>');
   });

   it('superscripts, subscripts, fractions and text', () => {
      expect(math('$O(n^2)$')).toBe('<span class="ai-math">O(n<sup>2</sup>)</span>');
      expect(math('$x_{i+1}$')).toBe('<span class="ai-math">x<sub>i+1</sub></span>');
      expect(math('$\\frac{a}{b}$')).toBe('<span class="ai-math">a/b</span>');
      expect(math('$\\text{rows} \\approx 10^{6}$')).toBe('<span class="ai-math">rows ≈ 10<sup>6</sup></span>');
   });

   it('display math', () => {
      expect(math('$$\\sum_{i} x_i$$')).toBe('<span class="ai-math ai-math-display">∑<sub>i</sub> x<sub>i</sub></span>');
      expect(math('\\[a \\neq b\\]')).toBe('<span class="ai-math ai-math-display">a ≠ b</span>');
   });

   it('unknown commands stay visible', () => {
      expect(math('$\\foo x$')).toBe('<span class="ai-math">\\foo x</span>');
   });

   it('prices and code are not math', () => {
      expect(math('it costs $5 or $10')).toBe('it costs $5 or $10');
      expect(math('between $ 1 and 2 $')).toBe('between $ 1 and 2 $');
      expect(math('`SELECT \'$x$\'`')).toContain('<code>');
      expect(math('`SELECT \'$x$\'`')).not.toContain('ai-math');
   });

   it('math is escaped', () => {
      const html = math('$<img src=x onerror=alert(1)>$ and $\\text{<b>}$');
      expect(html).not.toMatch(/<(img|b)[\s>]/i);
      expect(html).toContain('&lt;img');
   });
});
