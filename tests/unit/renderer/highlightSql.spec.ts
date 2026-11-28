import { describe, expect, it } from 'vitest';

import { highlightSql } from '@/libs/editor/sql/highlightSql';

/** Text of the spans with class `sql-hl-<token>` */
const tokens = (html: string, token: string) =>
   [...html.matchAll(new RegExp(`<span class="sql-hl-${token}">(.*?)</span>`, 'g'))].map(m => m[1]);

describe('highlightSql', () => {
   it('tokenizes like the code editor', () => {
      const html = highlightSql('SELECT COUNT(id), NULL FROM t WHERE a = \'x\' -- note', 'mysql');
      expect(tokens(html, 'keyword')).toEqual(['SELECT', 'COUNT', 'FROM', 'WHERE']);
      expect(tokens(html, 'punctuation')).toEqual(['(', ')']);
      expect(tokens(html, 'atom')).toEqual(['NULL']);
      expect(tokens(html, 'operator')).toEqual(['=']);
      expect(tokens(html, 'string')).toEqual(['&#39;x&#39;']);
      expect(tokens(html, 'comment')).toEqual(['-- note']);
   });

   it('follows the dialect of the connection', () => {
      // DATE_FORMAT is a MySQL function, unknown to PostgreSQL
      expect(tokens(highlightSql('SELECT DATE_FORMAT(d, 1)', 'mysql'), 'builtin')).toEqual(['DATE_FORMAT']);
      expect(tokens(highlightSql('SELECT DATE_FORMAT(d, 1)', 'postgresql'), 'builtin')).toEqual([]);
   });

   it('escapes HTML and keeps the text unchanged', () => {
      const sql = 'SELECT \'<b>&</b>\' AS "x"\nFROM t';
      const html = highlightSql(sql, 'postgresql');
      expect(html).not.toContain('<b>');
      const text = html.replace(/<[^>]+>/g, '')
         .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&');
      expect(text).toBe(sql);
   });
});
