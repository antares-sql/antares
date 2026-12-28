import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';

import { changedLines, lineChange, setOriginal } from '@/libs/editor/changedLines';

const open = (original: string | null, doc = original ?? '') => EditorState.create({ doc, extensions: changedLines(original) });

/** The mark of each line, `.` for the ones that did not change */
const marks = (state: EditorState) => Array.from({ length: state.doc.lines }, (_, i) => {
   const change = lineChange(state, state.doc.line(i + 1).from);
   return { added: '+', modified: '~', deletedAbove: '^', deletedBelow: 'v' }[change] ?? '.';
}).join('');

const compare = (original: string, doc: string) => marks(open(original, doc));

describe('changedLines', () => {
   it('marks nothing without an original or with the same text', () => {
      expect(marks(open(null, 'a\nb'))).toBe('..');
      expect(marks(open('a\nb'))).toBe('..');
   });

   it('marks the lines added, also the last one', () => {
      expect(compare('aaa\nbbb', 'xxx\naaa\nbbb')).toBe('+..');
      expect(compare('aaa\nbbb', 'aaa\nxxx\nbbb')).toBe('.+.');
      expect(compare('aaa\nbbb', 'aaa\nbbb\nxxx')).toBe('..+');
      expect(compare('SELECT a,\n   b\nFROM t', 'SELECT a,\n   c,\n   b\nFROM t')).toBe('.+..');
   });

   it('marks the lines modified', () => {
      expect(compare('aaa\nbbb\nccc', 'aaa\nbxb\nccc')).toBe('.~.');
      expect(compare('aaa\nbbb\nccc', 'aaa\nbbb\ncxc')).toBe('..~');
   });

   it('marks where lines were deleted, also the last one', () => {
      expect(compare('aaa\nbbb', 'bbb')).toBe('^');
      expect(compare('aaa\nbbb\nccc', 'aaa\nccc')).toBe('.^');
      expect(compare('aaa\nbbb\nccc', 'aaa\nbbb')).toBe('.v');
   });

   it('does not mark a line left as it was between two changed ones', () => {
      expect(compare('ORDER BY title;\n\nSELECT count(*)\nFROM actor;', 'ORDER BY title;\n-- new\n\nFROM actor;')).toBe('.+.^');
      expect(compare('a = 1;\nb = 2;\nc = 3;', 'a = 10;\nb = 2;\nc = 30;')).toBe('~.~');
   });

   it('leaves without a mark only lines of the original, in their order, after any edit', () => {
      const original = Array.from({ length: 40 }, (_, i) => `line ${i % 7} of ${i};`).join('\n');
      let state = open(original);
      for (let i = 1; i <= 60; i++) {
         const from = (i * 7919) % (state.doc.length + 1);
         const to = Math.min(state.doc.length, from + (i * 31) % 25);
         state = state.update({ changes: { from, to, insert: ['', 'x', '\n', 'new\nlines\n'][i % 4] } }).state;
         // Every line without a mark is one of the original
         const same = [...marks(state)].map((mark, n) => '+~'.includes(mark) ? null : state.doc.line(n + 1).text).filter(text => text !== null);
         const lines = original.split('\n');
         let position = -1;
         for (const text of same) {
            position = lines.indexOf(text, position + 1);
            expect(position).toBeGreaterThan(-1);
         }
      }
      state = state.update({ changes: { from: 0, to: state.doc.length, insert: original } }).state;
      expect(marks(state)).toBe('.'.repeat(40));
   });

   it('does not take the line endings for a change', () => {
      expect(compare('aaa\r\nbbb\r\n', 'aaa\nbbb\n')).toBe('...');
   });

   it('follows the original when the text is saved', () => {
      let state = open('aaa\nbbb', 'aaa\nbxb');
      expect(marks(state)).toBe('.~');
      state = state.update({ effects: setOriginal('aaa\nbxb') }).state;
      expect(marks(state)).toBe('..');
      state = state.update({ effects: setOriginal(null) }).state;
      expect(marks(state)).toBe('..');
   });

   it('has no marks left when every change is undone', () => {
      let state = open('aaa\nbbb\nccc');
      state = state.update({ changes: { from: 11, insert: '\nddd' } }).state;
      state = state.update({ changes: { from: 0, to: 4 } }).state;
      expect(marks(state)).toBe('^.+');
      state = state.update({ changes: { from: 7, to: 11 } }).state;
      state = state.update({ changes: { from: 0, insert: 'aaa\n' } }).state;
      expect(marks(state)).toBe('...');
   });

   it('marks only the changed lines after several edits far from each other', () => {
      const lines = Array.from({ length: 200 }, (_, i) => `SELECT ${i} FROM table_${i};`);
      let state = open(lines.join('\n'));
      for (const n of [150, 90, 40, 5]) {
         const { from } = state.doc.line(n);
         state = state.update({ changes: { from, insert: `-- note ${n}\n` } }).state;
      }
      const marked = [...marks(state)].map((mark, i) => mark === '.' ? null : `${mark}${state.doc.line(i + 1).text}`).filter(Boolean);
      expect(marked).toEqual(['+-- note 5', '+-- note 40', '+-- note 90', '+-- note 150']);
   });
});
