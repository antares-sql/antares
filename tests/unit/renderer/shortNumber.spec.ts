import { describe, expect, it } from 'vitest';

import { shortNumber } from '@/libs/shortNumber';

describe('shortNumber', () => {
   it.each([
      ['1443.5200033252052', '1443.52'],
      ['-0.33333333333', '-0.3333'],
      ['2499.5', '2499.5'],
      ['1.0', '1'],
      ['0.0', '0'],
      ['0.00012345678', '0.0001235'],
      ['9.223372036854776e+18', '9223000000000000000'],
      ['9007199254740993.0', '9007199254740993'],
      ['42', '42'],
      ['inf', 'inf'],
      ['2025-05-28 12:00:00', '2025-05-28 12:00:00'],
      [null, null]
   ])('%s', (value, short) => {
      expect(shortNumber(value)).toBe(short);
   });
});
