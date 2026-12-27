import { describe, expect, it } from 'vitest';

import { exactDouble } from '../../../src/main/libs/db/core/exactDouble';

/** What the engine computes, with exact numbers and powers of two */
const valueOf = (sql: string) => {
   const [, mantissa, power] = /^(.+?)(?:\*POWER\(2e0,(-?\d+)\))?$/.exec(sql);
   if (power === undefined) return Number(mantissa);
   expect(Number.isSafeInteger(Number(mantissa))).toBe(true);
   return Number(mantissa) * 2 ** Number(power);
};

describe('exact doubles', () => {
   it.each([
      ['1.5', '1.5e0'], ['-81551.54', '-81551.54e0'], ['0', '0e0'], ['-0', '-0e0'], ['1e+21', '1e+21'], ['100', '100e0'],
      ['0.10000000000000001', '0.1e0'], // PostgreSQL 11 writes more digits than needed
      ['0.23970861584022018', '1079551632975513e0*POWER(2e0,-52)'],
      ['1e400', '1e400'], ['1e-400', '1e-400']
   ])('%s is written %s', (text, sql) => {
      expect(exactDouble(text)).toBe(sql);
   });

   it('keeps the value of any double', () => {
      const [double, bits] = [new Float64Array(1), new Uint32Array(2)];
      const values = [5e-324, 2.3e-308, Number.MAX_VALUE, -Number.MAX_VALUE, Number.MIN_VALUE, 2 ** 53, 2 ** 53 + 2];
      for (let i = 1; i < 2000; i++) {
         bits.set([Math.imul(i, 2654435761), Math.imul(i, 1597334677)]);
         double.set(new Float64Array(bits.buffer));
         if (Number.isFinite(double[0])) values.push(double[0]);
      }
      for (const value of values) {
         expect(valueOf(exactDouble(String(value)))).toBe(value);
         expect(valueOf(exactDouble(value.toPrecision(17)))).toBe(value);
      }
   });
});
