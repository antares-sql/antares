import { binaryValue } from 'common/libs/binaryValue';
import { describe, expect, it } from 'vitest';
import { reactive } from 'vue';

import { unproxify } from '../../../src/renderer/libs/unproxify';

describe('unproxify', () => {
   it('keeps the bytes, also when there are none', () => {
      const { rows } = unproxify(reactive({ rows: [{ a: new Uint8Array([0, 255]), b: new Uint8Array(), c: Buffer.from([1]), list: [new Uint8Array()], json: {}, text: 'x' }] }));
      const [{ a, b, c, list, json, text }] = rows;
      expect([a, b, c, list[0]].map(value => binaryValue(value)?.toString('hex'))).toEqual(['00ff', '', '01', '']);
      expect(binaryValue(json)).toBeNull();
      expect(text).toBe('x');
   });
});
