import { highlightCode, Tag, tagHighlighter } from '@lezer/highlight';
import { ThemeTokenKey } from 'common/themes/editorTheme';

import { tokenTags } from '../themes';
import { getSqlDialect } from './dialects';

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => htmlEntities[c]);

/** Same tag → token mapping as the code editor: each token becomes a `sql-hl-<token>` class (kebab-case) */
const highlighter = tagHighlighter(
   (Object.entries(tokenTags) as [ThemeTokenKey, Tag[]][]).flatMap(([token, tags]) => {
      const className = `sql-hl-${token.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}`;
      return tags.map(tag => ({ tag, class: className }));
   })
);

/**
 * SQL highlighted as HTML outside the code editor (console, history, notes), tokenized by the
 * editor's own parser of `dialect`: colors come from the `--syntax-*` variables of the active theme
 */
export const highlightSql = (sql: string, dialect?: string): string => {
   const tree = getSqlDialect(dialect).dialect.language.parser.parse(sql);
   let html = '';

   highlightCode(
      sql,
      tree,
      highlighter,
      (text, classes) => {
         html += classes ? `<span class="${classes}">${escapeHtml(text)}</span>` : escapeHtml(text);
      },
      () => {
         html += '\n';
      }
   );

   return html;
};
