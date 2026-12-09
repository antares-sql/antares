import type { HistoryRecord } from '@/stores/history';

/** Rows of the query history list: a day header before the queries run that day */
export type HistoryRow =
   | { kind: 'day'; key: string; label: string }
   | { kind: 'query'; key: string; record: HistoryRecord };

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

/** "Today", "Yesterday" (in the UI language), otherwise the date; the year only when it isn't the current one */
export const dayLabel = (value: Date | string, now: Date, locale: string): string => {
   const date = new Date(value);
   const days = Math.round((startOfDay(now).getTime() - startOfDay(date).getTime()) / 86400000);

   if (days === 0 || days === 1) {
      const label = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-days, 'day');
      return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
   }

   return date.toLocaleDateString(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
   });
};

/** The history (newest first) as list rows, with a day row before the queries of each day */
export const buildHistoryRows = (records: HistoryRecord[], now: Date, locale: string): HistoryRow[] => {
   const rows: HistoryRow[] = [];
   let lastDay: string = null;

   for (const record of records) {
      const day = dayKey(new Date(record.date));
      if (day !== lastDay) {
         rows.push({ kind: 'day', key: `day-${day}`, label: dayLabel(record.date, now, locale) });
         lastDay = day;
      }
      rows.push({ kind: 'query', key: record.uid, record });
   }

   return rows;
};

/** Index of the query row `step` queries away from `current` (day rows are skipped), kept within the list; -1 without queries */
export const moveSelection = (rows: HistoryRow[], current: number, step: number): number => {
   const queries = rows.reduce<number[]>((acc, row, i) => row.kind === 'query' ? [...acc, i] : acc, []);
   if (!queries.length) return -1;

   const position = queries.indexOf(current);
   if (position === -1) return queries[0];

   return queries[Math.min(Math.max(position + step, 0), queries.length - 1)];
};
