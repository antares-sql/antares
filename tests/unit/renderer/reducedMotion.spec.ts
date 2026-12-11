import { describe, expect, it } from 'vitest';

import { isReduceMotion, resolveReducedMotion } from '@/libs/reducedMotion';

describe('resolveReducedMotion', () => {
   it('follows the system preference by default', () => {
      expect(resolveReducedMotion('system', true)).toBe(true);
      expect(resolveReducedMotion('system', false)).toBe(false);
   });

   it('lets the setting override the system', () => {
      expect(resolveReducedMotion('always', false)).toBe(true);
      expect(resolveReducedMotion('never', true)).toBe(false);
   });
});

describe('isReduceMotion', () => {
   it('accepts only the offered modes', () => {
      expect(['system', 'always', 'never'].every(isReduceMotion)).toBe(true);
      expect(isReduceMotion(true)).toBe(false);
      expect(isReduceMotion('reduce')).toBe(false);
   });
});
