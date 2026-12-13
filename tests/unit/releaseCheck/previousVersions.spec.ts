import { describe, expect, it } from 'vitest';

import { pickPrevious } from '../../../scripts/releaseCheck/previousVersions';

const release = (tagName: string, isPrerelease = false, isDraft = false) => ({ tagName, isPrerelease, isDraft, publishedAt: '' });

describe('pickPrevious', () => {
   it('picks the latest stable and the latest beta', () => {
      expect(pickPrevious([
         release('v0.7.36-beta.6', true),
         release('v0.7.36-beta.5', true),
         release('v0.7.35')
      ])).toEqual({ stable: '0.7.35', beta: '0.7.36-beta.6' });
   });

   it('orders by version, not by list order', () => {
      expect(pickPrevious([
         release('v0.7.36-beta.10', true),
         release('v0.7.36-beta.9', true),
         release('v0.7.34'),
         release('v0.7.35')
      ]).beta).toBe('0.7.36-beta.10');
      expect(pickPrevious([release('v0.7.34'), release('v0.7.35')]).stable).toBe('0.7.35');
   });

   it('skips the beta when it is older than the stable', () => {
      expect(pickPrevious([
         release('v0.7.35'),
         release('v0.7.35-beta.3', true)
      ])).toEqual({ stable: '0.7.35', beta: null });
   });

   it('ignores drafts and handles no prereleases', () => {
      expect(pickPrevious([
         release('v0.7.37', false, true),
         release('v0.7.35')
      ])).toEqual({ stable: '0.7.35', beta: null });
   });
});
