import { describe, expect, it } from 'vitest';

import { lineDiff } from '../../../src/renderer/libs/ai/lineDiff';

describe('AI line diff', () => {
   it('equal texts are all same', () => {
      expect(lineDiff('a\nb', 'a\nb')).toEqual([{ type: 'same', text: 'a' }, { type: 'same', text: 'b' }]);
   });

   it('detects added and removed lines', () => {
      expect(lineDiff('SELECT *\nFROM t\nWHERE a = 1', 'SELECT id\nFROM t\nWHERE a = 1\nLIMIT 10')).toEqual([
         { type: 'del', text: 'SELECT *' },
         { type: 'add', text: 'SELECT id' },
         { type: 'same', text: 'FROM t' },
         { type: 'same', text: 'WHERE a = 1' },
         { type: 'add', text: 'LIMIT 10' }
      ]);
   });

   it('empty before is all additions', () => {
      expect(lineDiff('', 'x')).toEqual([{ type: 'add', text: 'x' }]);
   });

   it('null over the limit', () => {
      expect(lineDiff('a\n'.repeat(10), 'b', 5)).toBeNull();
   });
});
