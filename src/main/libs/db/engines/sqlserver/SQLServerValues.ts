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

/** Scale of the exact numeric types: tedious reads them as JavaScript numbers, which drop the trailing zeros */
function exactScale (type: string, scale?: number): number {
   if (type === 'decimal' || type === 'numeric') return scale ?? 0;
   if (type === 'money' || type === 'smallmoney') return 4;
   return 0;
}

/** Row values ready for the renderer: dates as text in the SQL Server format, BIT as 0/1, decimals with their scale */
export function convertRow (row: unknown[], columns: { type: string; scale?: number }[]): unknown[] {
   return row.map((value, i) => {
      if (value instanceof Date) return formatTemporal(value, columns[i]?.type, columns[i]?.scale);
      if (typeof value === 'boolean') return value ? 1 : 0;
      if (typeof value === 'number') {
         const scale = exactScale(columns[i]?.type, columns[i]?.scale);
         if (scale) return value.toFixed(scale);
      }
      return value;
   });
}

/** Length of a result column. For DATETIME and SMALLDATETIME the driver gives their bytes: here the digits of the fraction of seconds */
export function resultLength (column: { type: string; length?: number; precision?: number }): number {
   const type = column.type.toLowerCase();
   if (type === 'datetime') return 3;
   if (type === 'smalldatetime') return 0;
   return column.length ?? column.precision;
}

/** Types that can be declared with a MAX length: reported as types of their own (VARCHAR(MAX)...) */
const MAX_TYPES = ['varchar', 'nvarchar', 'varbinary'];

/** Type name as shown by the app: VARCHAR(MAX) instead of VARCHAR with length -1 */
export function typeName (type: string, maxLength?: number): string {
   const name = type.toUpperCase();
   return MAX_TYPES.includes(type.toLowerCase()) && maxLength === -1 ? `${name}(MAX)` : name;
}
