// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { noteTitle, queryTargetTab, renderNoteMarkdown } from '@/libs/notes';
import type { ConnectionNote } from '@/stores/scratchpad';

const note = (fields: Partial<ConnectionNote>): ConnectionNote => ({
   uid: 'N:ABC',
   cUid: null,
   isArchived: false,
   type: 'note',
   note: '',
   date: new Date(),
   ...fields
});

describe('notes', () => {
   it('a query is listed by its name', () => {
      expect(noteTitle(note({ type: 'query', title: 'Top customers', note: 'SELECT 1' }))).toBe('Top customers');
   });

   it('without a name (or with the automatic one) the first line of the text is used', () => {
      expect(noteTitle(note({ type: 'query', title: '', note: '\n  SELECT *\nFROM t' }))).toBe('SELECT *');
      expect(noteTitle(note({ type: 'query', title: 'QUERY: N:ABC', note: 'SELECT 1' }))).toBe('SELECT 1');
      expect(noteTitle(note({ type: 'note', title: 'NOTE: N:ABC', note: '# Release notes\nbody' }))).toBe('Release notes');
      expect(noteTitle(note({ type: 'todo', title: 'TODO: N:ABC', note: '- [ ] Check the indexes' }))).toBe('Check the indexes');
      expect(noteTitle(note({ uid: 'N:LEGACY', note: '> quoted **text**' }))).toBe('quoted text');
   });

   it('a note with only marks is listed as it is written', () => {
      expect(noteTitle(note({ note: '---' }))).toBe('---');
      expect(noteTitle(note({ note: '' }))).toBe('');
   });

   it('renders markdown as before: no link targets, list items without parentheses', () => {
      const html = renderNoteMarkdown('# Title\n- item (detail)\n\n[site](https://example.com)', '');
      expect(html).toContain('<h1');
      expect(html).toContain('<li>item</li>');
      expect(html).toContain('<a>site</a>');
      expect(html).not.toContain('href');
   });

   it('escapes html and highlights the search term', () => {
      const html = renderNoteMarkdown('use <b> tags', 'TAGS');
      expect(html).toContain('&lt;b&gt;');
      expect(html).toContain('<span class="text-primary text-bold">tags</span>');
   });

   it('the parentheses of a list item are removed also around other marks, never in the HTML of an image', () => {
      expect(renderNoteMarkdown('- item (a **bold** detail) end', '')).toContain('<li>itemend</li>');
      expect(renderNoteMarkdown('- ![logo (small)](data:image/png;base64,AAAA)', '')).toContain('<img src="data:image/png;base64,AAAA" alt="logo (small)">');
   });

   it('an image that is not embedded is shown as its text, never loaded', () => {
      for (const src of ['https://example.com/a.png', '//example.com/share/a.png', 'file:///a.png', 'a.png', 'DATA:text/html,a']) {
         for (const search of ['', 'logo']) {
            const element = document.createElement('div');
            element.innerHTML = renderNoteMarkdown(`![my logo](${src})\n\n![my logo][ref]\n\n[ref]: ${src}`, search);
            expect(element.querySelector('img'), src).toBeNull();
            expect(element.textContent).toContain('my logo');
         }
      }
      expect(renderNoteMarkdown('![](https://example.com/a.png)', '')).toContain('https://example.com/a.png');
   });

   it.each([
      ['alternative text', '- ![(](x) y) ![a](/onerror=alert&#40;1&#41;//)'],
      ['title', '- ![a](x "(") b) ![c](/onerror=alert&#40;1&#41;//)'],
      ['html', '<img src=x onerror=alert(1)>'],
      ['nested list', '- a\n  - ![(](x) y) ![a](/onerror=alert&#40;1&#41;//)']
   ])('a note of an imported file never runs code: %s', (_, text) => {
      for (const search of ['', 'a', 'x', '(']) {
         const element = document.createElement('div');
         element.innerHTML = renderNoteMarkdown(text, search);
         const attributes = [...element.querySelectorAll('*')].flatMap(({ attributes }) => [...attributes].map(({ name }) => name));
         expect(attributes.filter(name => name.startsWith('on'))).toEqual([]);
      }
   });
});

describe('queryTargetTab', () => {
   it('a saved query replaces the content of the selected query tab', () => {
      expect(queryTargetTab({ uid: 'T1', type: 'query' })).toBe('T1');
   });

   it('opens a new tab when the selected tab is not a query', () => {
      expect(queryTargetTab({ uid: 'T1', type: 'data' })).toBeNull();
   });

   it('opens a new tab when the connection has no tabs', () => {
      expect(queryTargetTab(undefined)).toBeNull();
      expect(queryTargetTab(null)).toBeNull();
   });
});
