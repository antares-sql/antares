import { Marked } from 'marked';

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

/** Own instance: the global `marked` is configured by the changelog */
const createRenderer = (dialect?: string) => new Marked({
   gfm: true,
   breaks: false,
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
