import { Difference, DifferenceCode } from 'common/interfaces/conversion';
import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';

import { enUS } from '../../../src/renderer/i18n/en-US';
import { itIT } from '../../../src/renderer/i18n/it-IT';
import { groupDifferences, groupText, itemText } from '../../../src/renderer/libs/differences';

/** All of them: a new code doesn't compile until it is here */
const CODES = Object.keys({
   typeAdapted: 1,
   digitsReduced: 1,
   enumAsText: 1,
   typeAsText: 1,
   numberAsText: 1,
   timeZoneLost: 1,
   fractionLost: 1,
   mixedValues: 1,
   generatedColumn: 1,
   onUpdateLost: 1,
   defaultLost: 1,
   autoIncrementLost: 1,
   commentLost: 1,
   invalidAsNull: 1,
   invalidReplaced: 1,
   invalidValues: 1,
   textShortened: 1,
   indexSkipped: 1,
   indexTooLong: 1,
   partialIndex: 1,
   primaryKeySkipped: 1,
   renamed: 1,
   nameNotAllowed: 1,
   foreignKeyOutside: 1,
   foreignKeyCycle: 1,
   foreignKeyTypes: 1,
   foreignKeyAction: 1,
   checkSkipped: 1,
   objectSkipped: 1,
   partitionMerged: 1,
   rowSecurityLost: 1,
   temporaryTable: 1,
   externalTable: 1
} satisfies Record<DifferenceCode, 1>) as DifferenceCode[];

const translator = (locale: 'en-US' | 'it-IT') => {
   const missing: string[] = [];
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const { t } = (createI18n as any)({
      legacy: false,
      locale,
      messages: { 'en-US': enUS, 'it-IT': itIT },
      fallbackLocale: [],
      missing: (_: string, key: string) => {
         missing.push(key);
      }
   }).global;
   return { t: t as Parameters<typeof groupText>[1], missing };
};
const { t } = translator('en-US');
const named = (difference: Partial<Difference>): Difference => ({ code: 'typeAdapted', level: 'adapted', ...difference });

describe('differences of a copy to another engine', () => {
   it.each(['en-US', 'it-IT'] as const)('every one has its text, with what it is about (%s)', locale => {
      const { t, missing } = translator(locale);
      for (const code of CODES) {
         const difference = named({ code, level: 'lossy', table: 'orders', column: 'total', name: 'ix', from: code === 'objectSkipped' ? 'view' : 'OLD', to: 'NEW', count: 2 });
         for (const items of [[difference], [difference, difference]]) {
            // The questions have their own text, in the window
            if (!['invalidValues', 'nameNotAllowed'].includes(code)) {
               const text = groupText(groupDifferences(items, 'lossy')[0], t);
               expect(text, code).not.toMatch(/[{}|]|undefined/);
               if (items.length > 1) expect(text, code).toContain('2');
            }
         }
         expect(itemText(difference, t), code).toContain('orders');
      }
      expect(missing).toEqual([]);
   });

   it('says once what is the same for many columns', () => {
      const differences = [
         named({ table: 'a', column: 'x', from: 'TINYINT', to: 'SMALLINT' }),
         named({ table: 'b', column: 'y', from: 'TINYINT', to: 'SMALLINT' }),
         named({ table: 'b', column: 'z', from: 'YEAR', to: 'SMALLINT' }),
         named({ code: 'commentLost', level: 'lossy', table: 'a', column: 'x' })
      ];
      const groups = groupDifferences(differences, 'adapted');
      expect(groups.map(group => groupText(group, t))).toEqual(['2 columns TINYINT become SMALLINT', '1 column YEAR becomes SMALLINT']);
      expect(groups[0].items.map(item => itemText(item, t))).toEqual(['a.x', 'b.y']);
      expect(groupDifferences(differences, 'excluded')).toEqual([]);
   });

   it('names what is not copied', () => {
      const views = ['v1', 'v2'].map(name => named({ code: 'objectSkipped', level: 'excluded', from: 'view', name }));
      const [group] = groupDifferences(views, 'excluded');
      expect(groupText(group, t)).toBe('2 views');
      expect(group.items.map(item => itemText(item, t))).toEqual(['v1', 'v2']);
   });
});
