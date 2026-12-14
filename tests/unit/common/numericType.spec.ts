import { describe, expect, it } from 'vitest';

import { isNumericType } from '../../../src/common/libs/numericType';

describe('isNumericType', () => {
   it('recognizes numeric types, with modifiers and driver names', () => {
      for (const type of ['INT', 'int unsigned', 'DECIMAL(10,2)', 'NEWDECIMAL', 'INT128', 'DECFLOAT', 'DOUBLE PRECISION', 'MONEY', 'BIGSERIAL', 'bigint unsigned zerofill', 'int2', 'INT4', 'int8', 'FLOAT4', 'float8', 'UNSIGNED BIG INT', 'big int'])
         expect(isNumericType(type), type).toBe(true);
   });

   it('rejects other types and missing ones', () => {
      for (const type of ['VARCHAR', 'DATE', 'BOOLEAN', '', null, undefined])
         expect(isNumericType(type), String(type)).toBe(false);
   });
});
