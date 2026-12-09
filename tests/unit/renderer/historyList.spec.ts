import { describe, expect, it } from 'vitest';

import { buildHistoryRows, dayLabel, HistoryRow, moveSelection } from '@/libs/historyList';
import type { HistoryRecord } from '@/stores/history';

const now = new Date(2026, 11, 9, 15, 0, 0);
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0, 0);
const record = (uid: string, date: Date | string): HistoryRecord => ({ uid, sql: `SELECT ${uid}`, date: date as Date, schema: 'public' });

const kinds = (rows: HistoryRow[]) => rows.map(r => r.kind === 'day' ? `#${r.label}` : r.record.uid);

describe('history list', () => {
   it('names today and yesterday, other days by date', () => {
      expect(dayLabel(at(9, 1), now, 'en-US')).toBe('Today');
      expect(dayLabel(at(8, 23), now, 'en-US')).toBe('Yesterday');
      expect(dayLabel(at(9, 1), now, 'it-IT')).toBe('Oggi');
      expect(dayLabel(at(3, 9), now, 'en-US')).toContain('December 3');
      expect(dayLabel(new Date(2025, 11, 3), now, 'en-US')).toContain('2025');
   });

   it('puts a day row before the queries of each day', () => {
      const rows = buildHistoryRows([
         record('a', at(9, 14)),
         record('b', at(9, 10)),
         record('c', at(8, 18)),
         record('d', at(3, 9))
      ], now, 'en-US');

      expect(kinds(rows)).toEqual(['#Today', 'a', 'b', '#Yesterday', 'c', expect.stringContaining('December 3'), 'd']);
      expect(new Set(rows.map(r => r.key)).size).toBe(rows.length);
   });

   it('reads the dates stored as strings', () => {
      const rows = buildHistoryRows([record('a', at(9, 14).toISOString())], now, 'en-US');
      expect(kinds(rows)).toEqual(['#Today', 'a']);
   });

   it('moves the selection over query rows only', () => {
      const rows = buildHistoryRows([
         record('a', at(9, 14)),
         record('b', at(8, 18)),
         record('c', at(8, 10))
      ], now, 'en-US'); // #Today a #Yesterday b c

      expect(moveSelection(rows, -1, 1)).toBe(1);
      expect(moveSelection(rows, 1, 1)).toBe(3);
      expect(moveSelection(rows, 3, -1)).toBe(1);
      expect(moveSelection(rows, 1, -1)).toBe(1); // clamped at the first query
      expect(moveSelection(rows, 3, 10)).toBe(4); // clamped at the last query
      expect(moveSelection(rows, 4, -10)).toBe(1);
   });

   it('has no selection without queries', () => {
      expect(moveSelection([], -1, 1)).toBe(-1);
   });
});
