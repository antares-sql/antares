import { describe, expect, it } from 'vitest';

import { doubleLiteral, exactDouble } from '../../../src/common/libs/exactDouble';
import { literalsOf } from '../../../src/common/libs/sqlLiterals';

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

describe('digits of a double in a statement', () => {
   const [big, small] = [`1${'0'.repeat(300)}`, `0.${'0'.repeat(299)}1`];

   it('stay as they are written, unless an engine would change them', () => {
      for (const text of ['1.50', '-0.1', '1e300', '0.1234567890123456', '0']) {
         expect(doubleLiteral(text)).toBe(text);
         expect(doubleLiteral(text, true)).toMatch(text === '1e300' ? /POWER/ : new RegExp(`^${text.replace('.', '\\.')}$`));
      }
      // 64 bits in Firebird 3
      expect(literalsOf('firebird').double('841624875048160000000')).toContain('e0');
      expect(doubleLiteral('0.23970861584022018')).toBe('0.23970861584022018');
      expect(doubleLiteral('0.23970861584022018', true)).toBe('1079551632975513e0*POWER(2e0,-52)');
   });

   it('have an exponent when they are too many', () => {
      expect([big, small].map(text => doubleLiteral(text))).toEqual(['1e+300', '1e-300']);
      expect([big, small].map(text => Number(valueOf(doubleLiteral(text, true))))).toEqual([1e300, 1e-300]);
   });

   it('out of range are left to the engine, that refuses them', () => {
      expect(doubleLiteral(`${big}${'0'.repeat(100)}`)).toBe(`${big}${'0'.repeat(100)}e0`);
   });
});
