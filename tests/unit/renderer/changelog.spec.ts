import { describe, expect, it } from 'vitest';

import { stripCommitRefs } from '@/libs/changelog';

const commit = '<a class="changelog-link" href="https://github.com/antares-sql/antares/commit/e8ae0b5f" title="" target="_blank">e8ae0b5</a>';

describe('stripCommitRefs', () => {
   it('drops the link to the commit at the end of an entry', () => {
      expect(stripCommitRefs(`<strong>core:</strong> create generated columns (${commit})`))
         .toBe('<strong>core:</strong> create generated columns');
   });

   it('keeps other parentheses and the spaces around them', () => {
      expect(stripCommitRefs('create and edit generated (computed) columns in the table designer'))
         .toBe('create and edit generated (computed) columns in the table designer');
   });

   it('drops every commit link, also with an issue link next to it', () => {
      const issue = '<a class="changelog-link" href="https://github.com/antares-sql/antares/issues/997" title="" target="_blank">#997</a>';
      expect(stripCommitRefs(`fix the tunnel (${commit}), closes (${issue})`)).toBe(`fix the tunnel, closes (${issue})`);
   });
});
