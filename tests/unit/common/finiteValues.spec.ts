import { formatRows } from 'common/libs/exportRows';
import { finiteValues } from 'common/libs/finiteValues';
import { describe, expect, it } from 'vitest';

const fields = { a: { type: 'DOUBLE', datePrecision: 0 }, b: { type: 'ARRAY', datePrecision: 0 } };
const row = { a: -Infinity, b: [NaN, 1.5, null] as unknown[] };

describe('NaN and the infinities', () => {
   it('are texts, at any depth, and the rest is untouched', () => {
      expect(finiteValues([row, { a: null }])).toEqual([{ a: '-Infinity', b: ['NaN', 1.5, null] }, { a: null }]);
      const finite = [{ a: 1, b: new Date(0), c: new Uint8Array([1]) }];
      expect(finiteValues(finite)).toBe(finite);
   });

   it('are never NULL in an export', () => {
      const text = (type: 'json' | 'csv' | 'md' | 'php') => formatRows({ type, content: [row], table: 't', client: 'pg', fields });
      expect(JSON.parse(text('json'))).toEqual([{ a: '-Infinity', b: ['NaN', 1.5, null] }]);
      expect(text('csv')).toContain('-Infinity;"[""NaN"",1.5,null]"');
      expect(text('md')).toContain('-Infinity');
      expect(text('md')).toContain('["NaN",1.5,null]');
      expect(text('php')).toContain('\'a\' => \'-Infinity\'');
      expect(text('php')).toContain('\'NaN\'');
   });
});
