import { describe, expect, it } from 'vitest';

import { formatRows } from '../../../src/renderer/libs/exportRows';

describe('formatRows', () => {
   const content = [{ id: 1, value: 1e-7, big: 1.5e21 }];

   it('writes CSV numbers without scientific notation', () => {
      expect(formatRows({ type: 'csv', content, table: 't' }))
         .toBe(`id;value;big\n1;0.0000001;15${'0'.repeat(20)}`);
   });

   it('writes Markdown numbers without scientific notation', () => {
      expect(formatRows({ type: 'md', content, table: 't' }).split('\n')[2])
         .toContain('| 0.0000001 |');
   });
});
