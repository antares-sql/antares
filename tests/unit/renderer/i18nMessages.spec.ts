/**
 * Every message compiles with vue-i18n's message syntax: `@`, `{`, `}`, `|` and `%` are special
 * (an unescaped `@` crashes the render of the component that shows it). Escape them as {'@'}.
 */
import { baseCompile } from '@intlify/message-compiler';
import { describe, expect, it } from 'vitest';

import { i18n } from '../../../src/renderer/i18n';
import { enUS } from '../../../src/renderer/i18n/en-US';
import { localesNames, partiallyAutomaticLocales } from '../../../src/renderer/i18n/supported-locales';

const flatten = (obj: Record<string, unknown>, prefix = ''): [string, string][] =>
   Object.entries(obj).flatMap(([key, value]) => typeof value === 'string'
      ? [[`${prefix}${key}`, value] as [string, string]]
      : flatten(value as Record<string, unknown>, `${prefix}${key}.`));

/** Values the message needs, like {name}: without one of them the text loses a part */
const placeholders = (message: string) => [...new Set(message.match(/\{[^}]*\}/g) || [])].sort().join();

const reference = Object.fromEntries(flatten(enUS as unknown as Record<string, unknown>));
const messages = i18n.global.messages.value as unknown as Record<string, Record<string, unknown>>;

describe('i18n messages', () => {
   it.each(Object.keys(localesNames))('every message of %s compiles', locale => {
      const broken: string[] = [];
      for (const [key, message] of flatten(messages[locale]))
         baseCompile(message, { onError: () => broken.push(key) });

      expect(broken).toEqual([]);
   });

   it.each(Object.keys(localesNames))('the messages of %s have the same values as the English ones', locale => {
      const different = flatten(messages[locale])
         .filter(([key, message]) => key in reference && message && placeholders(message) !== placeholders(reference[key]))
         .map(([key]) => key);

      expect(different).toEqual([]);
   });

   it('the languages translated in part automatically are among the supported ones', () => {
      expect(partiallyAutomaticLocales.filter(locale => !(locale in localesNames))).toEqual([]);
   });
});
