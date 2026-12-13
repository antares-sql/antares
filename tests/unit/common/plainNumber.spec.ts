import { describe, expect, it } from 'vitest';

import { numberToPlainString, plainNumber } from '../../../src/common/libs/plainNumber';

describe('numberToPlainString', () => {
   it('writes small numbers without exponent', () => {
      expect(numberToPlainString(1e-7)).toBe('0.0000001');
      expect(numberToPlainString(1.5e-7)).toBe('0.00000015');
      expect(numberToPlainString(-2.345e-10)).toBe('-0.0000000002345');
      expect(numberToPlainString(5e-324)).toBe(`0.${'0'.repeat(323)}5`);
   });

   it('writes big numbers without exponent', () => {
      expect(numberToPlainString(1e21)).toBe(`1${'0'.repeat(21)}`);
      expect(numberToPlainString(1.234e21)).toBe(`1234${'0'.repeat(18)}`);
      expect(numberToPlainString(-9.5e22)).toBe(`-95${'0'.repeat(21)}`);
   });

   it('keeps numbers String() already writes plainly', () => {
      expect(numberToPlainString(0)).toBe('0');
      expect(numberToPlainString(0.000001)).toBe('0.000001');
      expect(numberToPlainString(123.456)).toBe('123.456');
      expect(numberToPlainString(-42)).toBe('-42');
      expect(numberToPlainString(1e20)).toBe('100000000000000000000');
   });

   it('keeps NaN and infinities', () => {
      expect(numberToPlainString(NaN)).toBe('NaN');
      expect(numberToPlainString(Infinity)).toBe('Infinity');
      expect(numberToPlainString(-Infinity)).toBe('-Infinity');
   });

   it('gives back the same number', () => {
      for (const value of [1e-7, 1.5e-7, 3.14159e-12, 1.7976931348623157e308, 5e-324, 1.234e21])
         expect(Number(numberToPlainString(value))).toBe(value);
   });
});

describe('plainNumber', () => {
   it('writes only numbers as text', () => {
      expect(plainNumber(1e-7)).toBe('0.0000001');
      expect(plainNumber('1e-7')).toBe('1e-7');
      expect(plainNumber(null)).toBe(null);
   });
});
