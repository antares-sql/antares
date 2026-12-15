import { DEBUG_CONNECTION_PREFIX, getDebugConnections } from 'common/libs/testConnections';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { DEBUG_NOTE_PREFIX, getDebugNotes } from '@/libs/debugNotes';

// The SQLite debug connections exist only for the sample files found: fake the two of the samples
const sqliteUids = ['chinook', 'northwind'].map(name => `${DEBUG_CONNECTION_PREFIX}SQLITE${name.toUpperCase()}`);

describe('getDebugNotes', () => {
   const notes = getDebugNotes(new Date(2026, 11, 15, 12));

   it('gives every note a unique debug uid', () => {
      const uids = notes.map(n => n.uid);
      expect(new Set(uids).size).toBe(uids.length);
      expect(uids.every(uid => uid.startsWith(DEBUG_NOTE_PREFIX))).toBe(true);
   });

   it('belongs to all connections or to a debug connection', () => {
      const known = new Set([
         ...getDebugConnections({ ANTARES_TEST_SQLITE_DIR: path.join('missing', 'dir') }).map(c => c.uid),
         ...sqliteUids
      ]);
      for (const note of notes)
         expect(note.cUid === null || known.has(note.cUid), note.uid).toBe(true);
   });

   it('has notes, TODOs and saved queries with every chart type, some archived', () => {
      expect(new Set(notes.map(n => n.type))).toEqual(new Set(['note', 'todo', 'query']));
      expect(new Set(notes.map(n => n.chart?.type).filter(Boolean))).toEqual(new Set(['line', 'bar', 'scatter', 'pie', 'kpi']));
      expect(notes.some(n => n.isArchived)).toBe(true);
      expect(notes.some(n => n.type === 'query' && !n.chart)).toBe(true);
   });

   it('charts name columns the query returns, but the one meant not to fit', () => {
      for (const note of notes.filter(n => n.chart && n.uid !== `${DEBUG_NOTE_PREFIX}QBROKEN`)) {
         const { x, y, seriesBy } = note.chart;
         for (const column of [x, ...y, seriesBy].filter(Boolean))
            expect(note.note, `${note.uid}: ${column}`).toMatch(new RegExp(`\\b${column}\\b`));
      }
   });
});
