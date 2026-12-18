import { describe, expect, it } from 'vitest';

import { columnTypeClass } from '@/libs/columnType';

describe('columnTypeClass', () => {
   it.each([
      ['VARCHAR(20)', 'type-varchar'],
      ['TIMESTAMP(6) WITH TIME ZONE', 'type-timestamp_with_time_zone'],
      ['DECIMAL(18,3)', 'type-int'],
      ['UTINYINT', 'type-int'],
      ['INTEGER[]', 'type-array'],
      ['STRUCT(a INTEGER, b DECIMAL(4,2))', 'type-struct'],
      ['"char"', 'type-char'],
      ['', ''],
      [undefined, '']
   ])('%s', (type, expected) => {
      expect(columnTypeClass(type)).toBe(expected);
   });
});
