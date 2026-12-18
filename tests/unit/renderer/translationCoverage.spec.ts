import { describe, expect, it } from 'vitest';

import { translationCoverage } from '@/i18n/coverage';

const reference = { general: { yes: 'Yes', no: 'No' }, database: { table: 'Table', view: 'View' } };

describe('translationCoverage', () => {
   it('counts the strings of the reference present in the translation', () => {
      expect(translationCoverage(reference, reference)).toEqual({ total: 4, present: 4, percentage: 100 });
      expect(translationCoverage(reference, { general: { yes: 'Sì' } })).toEqual({ total: 4, present: 1, percentage: 25 });
      expect(translationCoverage(reference, {})).toEqual({ total: 4, present: 0, percentage: 0 });
   });

   it('ignores the strings the reference no longer has', () => {
      expect(translationCoverage(reference, { general: { yes: 'Sì', maybe: 'Forse' }, old: { a: 'a' } }).present).toBe(1);
   });
});
