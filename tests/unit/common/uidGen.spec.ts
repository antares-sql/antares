import { uidGen } from 'common/libs/uidGen';
import { describe, expect, it } from 'vitest';

describe('uidGen', () => {
   it('gives nine characters, after the prefix if there is one', () => {
      expect(uidGen()).toMatch(/^[0-9A-V]{9}$/);
      expect(uidGen('T')).toMatch(/^T:[0-9A-V]{9}$/);
   });

   it('never repeats an id, also over many blocks of random bytes', () => {
      const uids = Array.from({ length: 10_000 }, () => uidGen());
      expect(new Set(uids).size).toBe(uids.length);
      expect(uids.every(uid => uid.length === 9)).toBe(true);
   });
});
