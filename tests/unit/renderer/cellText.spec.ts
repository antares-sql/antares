import { describe, expect, it } from 'vitest';

import { formatCellValue } from '../../../src/renderer/libs/cellText';

describe('binary cells', () => {
   const uuid = Uint8Array.from(Buffer.from('00112233445566778899aabbccddeeff', 'hex')) as unknown as number[];

   it('shows the bytes of the types with a fixed length', () => {
      for (const type of ['BINARY', 'CHAR-BINARY']) expect(formatCellValue(uuid, type)).toBe('00112233445566778899aabbccddeeff');
   });

   it('shows the kind and the size of the others', () => {
      for (const type of ['VARBINARY', 'BLOB']) expect(formatCellValue(uuid, type)).toMatch(/16 B/);
   });
});
