import { TableField } from 'common/interfaces/antares';
import { valueToSqlString } from 'common/libs/sqlUtils';
import { describe, expect, it } from 'vitest';

import { formatCellValue } from '../../../src/renderer/libs/cellText';
import { columnValues } from '../../../src/renderer/libs/columnValues';
import { initialStates } from '../../../src/renderer/libs/insertRows';

/** As MySQL gives a BIT: its bytes, with zeros before the first bit */
const bytes = (bits: string) => Uint8Array.from(bits.padStart(Math.ceil(bits.length / 8) * 8, '0').match(/.{8}/g), byte => parseInt(byte, 2));
const long = '1110111110111110111110111110111110111110111110111110111110111110';

describe('bit strings', () => {
   const cases = ['0', '1', '011', '00000101', '11101111101111101', long];

   it.each(cases)('given as text, as PostgreSQL does, are shown and written as they are: %s', (bits) => {
      expect(formatCellValue(bits, 'BIT', bits.length)).toBe(bits);
      expect(valueToSqlString({ val: bits, client: 'pg', field: { type: 'BIT' } })).toBe(`b'${bits}'`);
      expect(columnValues([bits], 'sql', { type: 'BIT', length: bits.length }, 'pg').text).toBe(`b'${bits}'`);
      expect(columnValues([bits], 'lines', { type: 'BIT', length: bits.length }, 'pg').text).toBe(bits);
   });

   it.each(cases)('given as bytes, as MySQL does, are shown with the length of the column: %s', (bits) => {
      expect(formatCellValue(bytes(bits) as unknown as number[], 'BIT', bits.length)).toBe(bits);
      expect(valueToSqlString({ val: bytes(bits), client: 'mysql', field: { type: 'BIT' } })).toMatch(new RegExp(`^b'0*${bits}'$`));
   });

   it('of variable length are not filled up to the length of the column', () => {
      expect(formatCellValue('010', 'BIT VARYING', 8)).toBe('010');
      expect(valueToSqlString({ val: '010', client: 'pg', field: { type: 'BIT VARYING' } })).toBe('b\'010\'');
   });

   it('are read from the default of a column', () => {
      const value = (type: string, def: string) => initialStates([{ name: 'c', type, default: def } as TableField]).c.value;
      expect(value('BIT', 'b\'101\'')).toBe('101');
      expect(value('BIT', '\'101\'::"bit"')).toBe('101');
      expect(value('BIT VARYING', '\'10\'::"bit"')).toBe('10');
      expect(value('BIT', '0')).toBe('0');
   });
});
