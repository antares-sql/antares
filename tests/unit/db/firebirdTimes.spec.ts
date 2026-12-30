import xsqlvar = require('node-firebird/lib/wire/xsqlvar');
import { describe, expect, it } from 'vitest';

import { dayText, readExactTimes, timeText } from '../../../src/main/libs/db/engines/firebird/exactTimes';

describe('dates and times of Firebird', () => {
   it('keeps every day of the calendar of Firebird', () => {
      expect(dayText(-678575)).toBe('0001-01-01');
      expect(dayText(0)).toBe('1858-11-17');
      expect(dayText(40587)).toBe('1970-01-01');
      expect(dayText(2973483)).toBe('9999-12-31');
   });

   it('keeps the ten-thousandths of a second', () => {
      expect(timeText(0)).toBe('00:00:00.0000');
      expect(timeText(1)).toBe('00:00:00.0001');
      expect(timeText(378001234)).toBe('10:30:00.1234');
      expect(timeText(863999999)).toBe('23:59:59.9999');
   });

   it('is what the driver reads, with NULL', () => {
      readExactTimes();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const read = (Type: new () => any, numbers: number[], isOld = false) => {
         const next = () => numbers.shift();
         const value = new Type().decode({ readInt: next, readUInt: next }, isOld);
         expect(numbers).toEqual([]);
         return value;
      };
      expect(read(xsqlvar.SQLVarDate, [40587])).toBe('1970-01-01');
      expect(read(xsqlvar.SQLVarTime, [10001])).toBe('00:00:01.0001');
      expect(read(xsqlvar.SQLVarTimeStamp, [40587, 10001])).toBe('1970-01-01 00:00:01.0001');
      expect(read(xsqlvar.SQLVarTimeStamp, [40587, 10001, 0], true)).toBe('1970-01-01 00:00:01.0001');
      expect(read(xsqlvar.SQLVarTimeStamp, [0, 0, -1], true)).toBeNull();
      expect(read(xsqlvar.SQLVarDate, [0, -1], true)).toBeNull();
      expect(read(xsqlvar.SQLVarTime, [0, -1], true)).toBeNull();
   });
});
