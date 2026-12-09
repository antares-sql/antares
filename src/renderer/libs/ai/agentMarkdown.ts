import { Marked, TokenizerAndRendererExtension } from 'marked';

import { latexToHtml } from '@/libs/ai/latexText';
import { highlightSql } from '@/libs/editor/sql/highlightSql';

/*
 * Markdown written by an AI agent: untrusted (prompt injection can put anything in it).
 * No raw HTML, no images (they would load remote URLs), links only http(s), opened outside the app.
 */

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => htmlEntities[c]);

const safeHref = (href: string | null | undefined): string | null => {
   try {
      const url = new URL(href ?? '');
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
   }
   catch (_) {
      return null;
   }
};

/*
 * Math as agents write it: $$…$$ and \[…\] (display), $…$ and \(…\) (inline). A $…$ needs no space inside
 * its delimiters and no digit after it, so prices like "$5 or $10" stay text (same rule as pandoc).
 */
const MATH_PATTERNS: { regex: RegExp; display: boolean }[] = [
   { regex: /^\$\$([\s\S]+?)\$\$/, display: true },
   { regex: /^\\\[([\s\S]+?)\\\]/, display: true },
   { regex: /^\\\(([\s\S]+?)\\\)/, display: false },
   { regex: /^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/, display: false }
];

const mathExtension: TokenizerAndRendererExtension = {
   name: 'math',
   level: 'inline',
   start (src: string) {
      const found = [src.indexOf('$'), src.indexOf('\\('), src.indexOf('\\[')].filter(i => i >= 0);
      return found.length ? Math.min(...found) : undefined;
   },
   tokenizer (src: string) {
      for (const { regex, display } of MATH_PATTERNS) {
         const match = regex.exec(src);
         if (match) return { type: 'math', raw: match[0], text: match[1], display };
      }
      return undefined;
   },
   renderer (token) {
      return `<span class="ai-math${token.display ? ' ai-math-display' : ''}">${latexToHtml(token.text)}</span>`;
   }
};

/** Own instance: the global `marked` is configured by the changelog */
const createRenderer = (dialect?: string) => new Marked({
   gfm: true,
   breaks: false,
   extensions: [mathExtension],
   renderer: {
      html (html: string) {
         return escapeHtml(html);
      },
      image (_href: string, _title: string | null, text: string) {
         return escapeHtml(text ?? '');
      },
      link (href: string, title: string | null | undefined, text: string) {
         const url = safeHref(href);
         if (!url) return text;
         const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
         return `<a href="${escapeHtml(url)}"${titleAttr} data-external>${text}</a>`;
      },
      code (code: string, infostring: string | undefined) {
         const lang = (infostring ?? '').trim().split(/\s+/)[0].toLowerCase();
         const body = lang === 'sql' ? highlightSql(code, dialect) : escapeHtml(code);
         return `<pre class="ai-code"><code>${body}</code></pre>\n`;
      }
   }
});

const renderers = new Map<string, Marked>();

/** HTML of an agent message; `dialect` (workspace engine) colors SQL blocks */
export function renderAgentMarkdown (markdown: string, dialect?: string): string {
   const key = dialect ?? '';
   if (!renderers.has(key)) renderers.set(key, createRenderer(dialect));
   return renderers.get(key).parse(markdown, { async: false }) as string;
}
