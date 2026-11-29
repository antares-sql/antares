import { allFakers, faker } from '@faker-js/faker';
import FakerMethods from 'common/FakerMethods';
import { fakerGenerators, fakeValue } from 'common/libs/fakerCustom';
import { fakerLocales } from 'common/libs/fakerLocales';
import { describe, expect, it } from 'vitest';

import { enUS } from '../../../src/renderer/i18n/en-US';

const methods = FakerMethods._methods;

describe('fake data generators', () => {
   it('every method in the catalog has a generator and an en-US label', () => {
      const missing = methods.filter(m => !fakerGenerators[m.group]?.[m.name]).map(m => `${m.group}.${m.name}`);
      expect(missing).toEqual([]);

      const labels = enUS.faker as Record<string, string>;
      const unlabelled = [...new Set(methods.flatMap(m => [m.group, m.name]))].filter(k => !labels[k]);
      expect(unlabelled).toEqual([]);
   });

   it('every generator is in the catalog', () => {
      const listed = new Set(methods.map(m => `${m.group}.${m.name}`));
      const unlisted = Object.entries(fakerGenerators)
         .flatMap(([group, gens]) => Object.keys(gens).map(name => `${group}.${name}`))
         .filter(key => !listed.has(key));
      expect(unlisted).toEqual([]);
   });

   it.each(fakerLocales.map(l => l.value))('every method runs with the %s locale', locale => {
      const localeFaker = allFakers[locale as keyof typeof allFakers];
      for (const m of methods) {
         const params = m.params ? { min: 1, max: 10 } : undefined;
         const value = fakeValue(localeFaker, m.group, m.name, params);
         expect(value, `${m.group}.${m.name}`).not.toBeUndefined();
         expect(value, `${m.group}.${m.name}`).not.toBeNull();
      }
   });

   it('returns the declared type for typed methods', () => {
      expect(typeof fakeValue(faker, 'random', 'number')).toBe('number');
      expect(typeof fakeValue(faker, 'random', 'float')).toBe('number');
      expect(fakeValue(faker, 'date', 'past')).toBeInstanceOf(Date);
      expect(fakeValue(faker, 'time', 'random')).toMatch(/^\d{2}:\d{2}:\d{2}$/);
      expect(typeof fakeValue(faker, 'address', 'latitude')).toBe('string');
   });

   it('keeps numbers in the Faker 6 range (0-99999) unless a range is given', () => {
      for (let i = 0; i < 200; i++) {
         const n = fakeValue(faker, 'random', 'number') as number;
         expect(n).toBeGreaterThanOrEqual(0);
         expect(n).toBeLessThanOrEqual(99999);
      }
      expect(fakeValue(faker, 'random', 'number', { min: 5, max: 5 })).toBe(5);
      expect(fakeValue(faker, 'random', 'number', { min: 200000 })).toBe(200000);
      const cents = (fakeValue(faker, 'random', 'float') as number) * 100;
      expect(Math.abs(cents - Math.round(cents))).toBeLessThan(1e-6);
   });

   it('falls back to English for data not applicable to a locale', () => {
      expect(() => allFakers.it.person.suffix()).toThrow();
      expect(fakeValue(allFakers.it, 'name', 'suffix')).toBeTypeOf('string');
   });

   it('throws on unknown methods', () => {
      expect(() => fakeValue(faker, 'name', 'title')).toThrow('name.title');
   });

   it('the locale list matches the installed Faker locales', () => {
      const installed = Object.keys(allFakers).filter(k => k !== 'base').sort();
      expect(fakerLocales.map(l => l.value).sort()).toEqual(installed);
   });
});
