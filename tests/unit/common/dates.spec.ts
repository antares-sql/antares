import { dateTimePattern, formatDateTime, INVALID_DATE, isValidDateTime, parseDateTime } from 'common/libs/dates';
import { describe, expect, it } from 'vitest';

const FULL = 'YYYY-MM-DD HH:mm:ss.SSSSSS';

// Local time of a Date, formatted without the helper (tests run in any time zone)
const local = (date: Date) => {
   const p = (n: number, l = 2) => String(n).padStart(l, '0');
   return `${p(date.getFullYear(), 4)}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}.${p(date.getMilliseconds(), 3)}000`;
};

describe('dates', () => {
   // Expected values recorded from moment(value).format(FULL) before replacing moment
   it.each([
      ['2024-01-05', '2024-01-05 00:00:00.000000'],
      ['2024-01-05 10:20:30', '2024-01-05 10:20:30.000000'],
      ['2024-01-05T10:20:30', '2024-01-05 10:20:30.000000'],
      ['2024-01-05 10:20:30.1', '2024-01-05 10:20:30.100000'],
      ['2024-01-05 10:20', '2024-01-05 10:20:00.000000'],
      ['2024-01-05 24:00:00', '2024-01-06 00:00:00.000000'],
      ['2024-12-31 24:00:00', '2025-01-01 00:00:00.000000'],
      ['0000-01-01', '0000-01-01 00:00:00.000000'],
      ['2024-02-29', '2024-02-29 00:00:00.000000'],
      ['2024-1-5', '2024-01-05 00:00:00.000000'],
      ['20240105', '2024-01-05 00:00:00.000000'],
      ['2024-01', '2024-01-01 00:00:00.000000'],
      ['01/05/2024', '2024-01-05 00:00:00.000000']
   ])('reads %j as moment did', (value, expected) => {
      expect(formatDateTime(value, FULL)).toBe(expected);
   });

   it.each([
      '0000-00-00', '0000-00-00 00:00:00', '2024-02-30', '2023-02-29', '2024-13-01',
      '2024-01-05 23:59:60', '2024-01-05 25:00:00', '10:20:30', 'abc', '', null, new Date('x'), NaN
   ])('%j is invalid, as with moment', value => {
      expect(isValidDateTime(value)).toBe(false);
      expect(parseDateTime(value)).toBeNull();
      expect(formatDateTime(value, FULL)).toBe(INVALID_DATE);
   });

   it('keeps the microseconds of strings (moment truncated them to milliseconds)', () => {
      expect(formatDateTime('2024-01-05 10:20:30.123456', FULL)).toBe('2024-01-05 10:20:30.123456');
      expect(formatDateTime('2024-01-05 10:20:30.123456', 'HH:mm:ss.SSSS')).toBe('10:20:30.1234');
   });

   it('converts strings with an UTC offset to local time', () => {
      expect(formatDateTime('2024-01-05T10:20:30Z', FULL)).toBe(local(new Date(Date.UTC(2024, 0, 5, 10, 20, 30))));
      expect(formatDateTime('2024-01-05T10:20:30.5+02:00', FULL)).toBe(local(new Date(Date.UTC(2024, 0, 5, 8, 20, 30, 500))));
      expect(formatDateTime('2024-01-05T10:20:30-0330', FULL)).toBe(local(new Date(Date.UTC(2024, 0, 5, 13, 50, 30))));
   });

   it('reads Date objects and milliseconds in local time', () => {
      const date = new Date(2024, 0, 5, 10, 20, 30, 123);
      expect(formatDateTime(date, FULL)).toBe('2024-01-05 10:20:30.123000');
      expect(formatDateTime(date.getTime(), FULL)).toBe('2024-01-05 10:20:30.123000');
      expect(formatDateTime(0, FULL)).toBe(local(new Date(0)));
   });

   it('truncates the fraction of seconds like moment', () => {
      const date = new Date(2024, 0, 5, 10, 20, 30, 987);
      expect(['S', 'SS', 'SSS', 'SSSS'].map(p => formatDateTime(date, p))).toEqual(['9', '98', '987', '9870']);
   });

   it('formats the current time when the value is undefined', () => {
      const before = Date.now();
      const now = new Date(formatDateTime(undefined, 'YYYY-MM-DDTHH:mm:ss')).getTime();
      expect(now).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
      expect(now).toBeLessThanOrEqual(Date.now());
   });

   it('formats with the local UTC offset by default, like moment().format()', () => {
      const date = new Date(2024, 6, 5, 10, 20, 30);
      const offset = -date.getTimezoneOffset();
      const sign = offset < 0 ? '-' : '+';
      const hhmm = `${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}`;
      expect(formatDateTime(date)).toBe(`2024-07-05T10:20:30${sign}${hhmm}`);
   });

   it('keeps literal characters of the pattern', () => {
      const date = new Date(2024, 0, 5, 10, 20, 30);
      expect(formatDateTime(date, 'YYYY-MM-DD_HH-mm-ss')).toBe('2024-01-05_10-20-30');
      expect(formatDateTime(date, 'HH:mm:ss - YYYY/MM/DD')).toBe('10:20:30 - 2024/01/05');
   });

   it.each([
      [undefined, 'YYYY-MM-DD HH:mm:ss'],
      [false, 'YYYY-MM-DD HH:mm:ss'],
      [0, 'YYYY-MM-DD HH:mm:ss'],
      [1, 'YYYY-MM-DD HH:mm:ss.S'],
      [6, 'YYYY-MM-DD HH:mm:ss.SSSSSS']
   ] as const)('dateTimePattern(%j)', (precision, pattern) => {
      expect(dateTimePattern(precision)).toBe(pattern);
   });
});
