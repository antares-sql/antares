/**
 * Date parsing and formatting for the few patterns Antares uses (it replaces moment.js).
 *
 * Values are read the way moment(value) read them, so the same strings are valid or invalid
 * (e.g. MySQL zero dates '0000-00-00' are invalid and left as they are), with one difference:
 * the fraction of seconds of a string is kept as written, so DATETIME(6) values don't lose
 * their microseconds (a JavaScript Date only has milliseconds).
 */

export interface DateTimeParts {
   year: number;
   month: number; // 1-12
   day: number;
   hour: number;
   minute: number;
   second: number;
   fraction: string; // digits after the decimal point, as many as known
}

export type DateTimeInput = Date | string | number | DateTimeParts | null | undefined;

/** Pattern of moment().format() without arguments: local time with its UTC offset */
export const ISO_DATETIME = 'YYYY-MM-DDTHH:mm:ssZ';
export const INVALID_DATE = 'Invalid date';

// ISO 8601 dates, optionally followed by a time and an UTC offset (moment's ISO subset that Antares meets)
const isoRegex = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?|(\d{2})(\d{2}))?(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysInMonth = (year: number, month: number) =>
   month === 2 ? (isLeapYear(year) ? 29 : 28) : [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

const fromDate = (date: Date): DateTimeParts => ({
   year: date.getFullYear(),
   month: date.getMonth() + 1,
   day: date.getDate(),
   hour: date.getHours(),
   minute: date.getMinutes(),
   second: date.getSeconds(),
   fraction: String(date.getMilliseconds()).padStart(3, '0')
});

const toLocalDate = (parts: DateTimeParts) => {
   const date = new Date(2000, 0, 1, parts.hour, parts.minute, parts.second, Number(parts.fraction.slice(0, 3).padEnd(3, '0')));
   date.setFullYear(parts.year, parts.month - 1, parts.day); // also years before 100, that the constructor maps to 19xx
   return date;
};

const parseIsoString = (match: RegExpExecArray): DateTimeParts | null => {
   const [, year, month, day, basicMonth, basicDay, hour, minute, second, fraction = '', offset] = match;
   const parts: DateTimeParts = {
      year: Number(year),
      month: Number(month ?? basicMonth ?? 1),
      day: Number(day ?? basicDay ?? 1),
      hour: Number(hour ?? 0),
      minute: Number(minute ?? 0),
      second: Number(second ?? 0),
      fraction
   };

   if (parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > daysInMonth(parts.year, parts.month))
      return null;

   const isEndOfDay = parts.hour === 24 && parts.minute === 0 && parts.second === 0 && !/[1-9]/.test(fraction);
   if ((parts.hour > 23 && !isEndOfDay) || parts.minute > 59 || parts.second > 59)
      return null;

   if (!offset && !isEndOfDay) return parts;

   let date: Date;
   if (offset) { // Converted to local time, as moment does
      const utc = new Date(Date.UTC(2000, 0, 1, parts.hour, parts.minute, parts.second));
      utc.setUTCFullYear(parts.year, parts.month - 1, parts.day);
      if (offset.toUpperCase() !== 'Z') {
         const [, sign, hours, minutes = '0'] = /^([+-])(\d{2}):?(\d{2})?$/.exec(offset);
         utc.setUTCMinutes(utc.getUTCMinutes() - (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)));
      }
      date = utc;
   }
   else { // 24:00:00 is midnight of the next day
      date = toLocalDate({ ...parts, hour: 0 });
      date.setDate(date.getDate() + 1);
   }

   return { ...fromDate(date), fraction };
};

/**
 * Reads a date as moment(value) did: Date objects, milliseconds since the epoch, ISO 8601 strings
 * (local time unless they have an offset) and, as fallback, strings that the Date constructor understands.
 * `undefined` is the current time; invalid values give null.
 */
export const parseDateTime = (value?: DateTimeInput): DateTimeParts | null => {
   if (value === undefined) return fromDate(new Date());
   if (value === null) return null;

   if (value instanceof Date)
      return isNaN(value.getTime()) ? null : fromDate(value);

   if (typeof value === 'number')
      return isNaN(value) ? null : fromDate(new Date(value));

   if (typeof value === 'object')
      return value;

   const match = isoRegex.exec(value.trim());
   if (match) return parseIsoString(match);

   const date = new Date(value);
   return isNaN(date.getTime()) ? null : fromDate(date);
};

/** The text of a date with its UTC offset ('2024-05-01 10:30:00+02', '2024-05-01T10:30:00Z'): formatDateTime() would make it local */
export const hasUtcOffset = (value: unknown) => typeof value === 'string' && !!isoRegex.exec(value.trim())?.[10];

export const isValidDateTime = (value?: DateTimeInput) => parseDateTime(value) !== null;

const pad = (n: number, length = 2) => String(n).padStart(length, '0');

const utcOffset = (parts: DateTimeParts) => {
   const minutes = -toLocalDate(parts).getTimezoneOffset();
   const abs = Math.abs(minutes);
   return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
};

/**
 * Formats a date with moment's tokens YYYY, MM, DD, HH, mm, ss, S… (fraction of seconds, truncated)
 * and Z (UTC offset). Invalid dates give 'Invalid date', like moment.
 */
export const formatDateTime = (value: DateTimeInput, pattern = ISO_DATETIME) => {
   const parts = parseDateTime(value);
   if (!parts) return INVALID_DATE;

   return pattern.replace(/YYYY|MM|DD|HH|mm|ss|S{1,9}|Z/g, token => {
      switch (token) {
         case 'YYYY': return pad(parts.year, 4);
         case 'MM': return pad(parts.month);
         case 'DD': return pad(parts.day);
         case 'HH': return pad(parts.hour);
         case 'mm': return pad(parts.minute);
         case 'ss': return pad(parts.second);
         case 'Z': return utcOffset(parts);
         default: return parts.fraction.padEnd(token.length, '0').slice(0, token.length);
      }
   });
};

/** Pattern of a DATETIME with `precision` digits of fraction of seconds (e.g. 3 → 'YYYY-MM-DD HH:mm:ss.SSS') */
export const dateTimePattern = (precision?: number | false) =>
   `YYYY-MM-DD HH:mm:ss${Number(precision) > 0 ? `.${'S'.repeat(Number(precision))}` : ''}`;

/** Digits of the fraction of seconds of a value, without the zeros at the end: at most 9, as in a pattern */
export const fractionDigits = (value: DateTimeInput) =>
   parseDateTime(value)?.fraction.slice(0, 9).replace(/0+$/, '').length ?? 0;
