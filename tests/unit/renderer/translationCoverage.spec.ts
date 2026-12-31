import { describe, expect, it } from 'vitest';

import { translationCoverage } from '@/i18n/coverage';

const reference = { general: { yes: 'Yes', no: 'No' }, database: { table: 'Table', view: 'View' } };

describe('translationCoverage', () => {
   it('counts the strings of the reference present in the translation', () => {
      expect(translationCoverage(reference, reference)).toEqual({ total: 4, present: 4, missing: [], percentage: 100 });
      expect(translationCoverage(reference, { general: { yes: 'Sì' } })).toEqual({ total: 4, present: 1, missing: ['general.no', 'database.table', 'database.view'], percentage: 25 });
      expect(translationCoverage(reference, {})).toMatchObject({ total: 4, present: 0, percentage: 0 });
   });

   it('counts the strings of the groups inside a group', () => {
      const nested = { database: { table: 'Table', comparison: { same: 'Equal', other: 'Different' } } };
      expect(translationCoverage(nested, { database: { table: 'Tabella', comparison: { same: 'Uguali' } } }))
         .toMatchObject({ total: 3, present: 2, missing: ['database.comparison.other'] });
   });

   it('ignores the strings the reference no longer has', () => {
      expect(translationCoverage(reference, { general: { yes: 'Sì', maybe: 'Forse' }, old: { a: 'a' } }).present).toBe(1);
   });
});
