/**
 * Conversion of the values read by tedious to the representation used by the app.
 * The connection reads dates as UTC (useUTC), so the UTC fields of the Date are the stored values.
 * tedious keeps the digits beyond the milliseconds (time, datetime2, datetimeoffset have 100 ns precision)
 * in `nanosecondsDelta` (seconds).
 */

type TediousDate = Date & { nanosecondsDelta?: number };

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

/** Fraction of second with `scale` digits (0-7) */
function fraction (date: TediousDate, scale: number): string {
   if (!scale) return '';
   const ticks = date.getUTCMilliseconds() * 10000 + Math.round((date.nanosecondsDelta ?? 0) * 1e7);
   return `.${pad(ticks, 7).slice(0, scale)}`;
}

const datePart = (date: Date) => `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const timePart = (date: Date) => `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;

/** Text of a date/time value of the given SQL Server type (lower case, as in the column metadata) */
export function formatTemporal (value: Date, type: string, scale?: number): string {
   const date = value as TediousDate;
   // Fractional digits: datetime has 3 (rounded to 1/300 s), the others their column scale (default 7)
   const digits = scale ?? 7;

   switch (type) {
      case 'date':
         return datePart(date);
      case 'time':
         return `${timePart(date)}${fraction(date, digits)}`;
      case 'smalldatetime':
         return `${datePart(date)} ${timePart(date)}`;
      case 'datetime':
         return `${datePart(date)} ${timePart(date)}${fraction(date, 3)}`;
      case 'datetimeoffset':
         // tedious converts the value to UTC: the original offset is lost, the instant is the same
         return `${datePart(date)} ${timePart(date)}${fraction(date, digits)} +00:00`;
      default: // datetime2
         return `${datePart(date)} ${timePart(date)}${fraction(date, digits)}`;
   }
}

/** Row values ready for the renderer: dates as text in the SQL Server format */
export function convertRow (row: unknown[], columns: { type: string; scale?: number }[]): unknown[] {
   return row.map((value, i) => value instanceof Date ? formatTemporal(value, columns[i]?.type, columns[i]?.scale) : value);
}
