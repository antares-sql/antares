import { describe, expect, it } from 'vitest';

import { formatCellValue } from '../../../src/renderer/libs/cellText';

describe('dates', () => {
   it('shows a text as the database has it', () => {
      for (const text of ['2024-05-01', '2024-05-01 10:30:00', '2024-05']) expect(formatCellValue(text, 'DATE')).toBe(text);
      expect(formatCellValue(new Date(2024, 4, 1), 'DATE')).toBe('2024-05-01');
   });
});

describe('binary cells', () => {
   const uuid = Uint8Array.from(Buffer.from('00112233445566778899aabbccddeeff', 'hex')) as unknown as number[];

   it('shows the bytes of the types with a fixed length', () => {
      for (const type of ['BINARY', 'CHAR-BINARY']) expect(formatCellValue(uuid, type)).toBe('00112233445566778899aabbccddeeff');
   });

   it('shows the kind and the size of the others', () => {
      for (const type of ['VARBINARY', 'BLOB']) expect(formatCellValue(uuid, type)).toMatch(/16 B/);
   });
});
