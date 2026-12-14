import { describe, expect, it } from 'vitest';

import { statementRange } from '@/libs/statementRange';

describe('statementRange', () => {
   const doc = 'SELECT 1;\n-- note\nSELECT * FROM flim;\nSELECT 3;';

   it('finds the statement of a script run whole', () => {
      const range = statementRange({ doc, executed: doc, index: 2, client: 'pg' });
      expect(doc.slice(range.from, range.to)).toBe('SELECT * FROM flim;');
   });

   it('finds it inside the part of the document that was run (selection or query at cursor)', () => {
      const executed = 'SELECT * FROM flim;\nSELECT 3;';
      const range = statementRange({ doc, executed, index: 1, client: 'pg' });
      expect(doc.slice(range.from, range.to)).toBe('SELECT * FROM flim;');
   });

   it('prefers the copy of the executed text nearest the cursor', () => {
      const twice = 'SELECT x;\nSELECT x;';
      const range = statementRange({ doc: twice, executed: 'SELECT x;', index: 1, client: 'pg', cursor: 15 });
      expect(range).toEqual({ from: 10, to: 19, start: 10 });
   });

   it('finds SQL Server batches split on GO', () => {
      const batches = 'SELECT 1\nGO\nSELECT * FROM flim\nGO\nSELECT 3';
      const range = statementRange({ doc: batches, executed: batches, index: 2, client: 'mssql' });
      expect(batches.slice(range.from, range.to)).toBe('SELECT * FROM flim');
   });

   it('tells where the text sent to the engine starts, comments included', () => {
      const range = statementRange({ doc, executed: doc, index: 2, client: 'pg' });
      expect(range.start).toBe(doc.indexOf('-- note'));
   });

   it('gives up when the executed text is no longer in the editor', () => {
      expect(statementRange({ doc: 'SELECT 9;', executed: doc, index: 2, client: 'pg' })).toBeNull();
      expect(statementRange({ doc, executed: doc, index: 9, client: 'pg' })).toBeNull();
   });
});
