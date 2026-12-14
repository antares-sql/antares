/** Something listed by date (query history entries, notes) */
export interface DatedRecord {
   uid: string;
   date: Date | string;
}

/** Rows of a list grouped by day: a day header before the records of each day */
export type DayRow<T extends DatedRecord> =
   | { kind: 'day'; key: string; label: string }
   | { kind: 'record'; key: string; record: T };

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

/** Records (newest first) as list rows, with a day row before the records of each day */
export const buildDayRows = <T extends DatedRecord>(records: T[], now: Date, locale: string): DayRow<T>[] => {
   const rows: DayRow<T>[] = [];
   let lastDay: string = null;

   for (const record of records) {
      const day = dayKey(new Date(record.date));
      if (day !== lastDay) {
         rows.push({ kind: 'day', key: `day-${day}`, label: dayLabel(record.date, now, locale) });
         lastDay = day;
      }
      rows.push({ kind: 'record', key: record.uid, record });
   }

   return rows;
};

/** Index of the record row `step` records away from `current` (day rows are skipped), kept within the list; -1 without records */
export const moveSelection = (rows: DayRow<DatedRecord>[], current: number, step: number): number => {
   const records = rows.reduce<number[]>((acc, row, i) => row.kind === 'record' ? [...acc, i] : acc, []);
   if (!records.length) return -1;

   const position = records.indexOf(current);
   if (position === -1) return records[0];

   return records[Math.min(Math.max(position + step, 0), records.length - 1)];
};
