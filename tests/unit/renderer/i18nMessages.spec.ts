/**
 * Every en-US message compiles with vue-i18n's message syntax: `@`, `{`, `}`, `|` and `%` are special
 * (an unescaped `@` crashes the render of the component that shows it). Escape them as {'@'}.
 */
import { baseCompile } from '@intlify/message-compiler';
import { describe, expect, it } from 'vitest';

import { enUS } from '../../../src/renderer/i18n/en-US';

const flatten = (obj: Record<string, unknown>, prefix = ''): [string, string][] =>
   Object.entries(obj).flatMap(([key, value]) => typeof value === 'string'
      ? [[`${prefix}${key}`, value] as [string, string]]
      : flatten(value as Record<string, unknown>, `${prefix}${key}.`));

describe('i18n messages', () => {
   it('every en-US message compiles', () => {
      const broken: string[] = [];
      for (const [key, message] of flatten(enUS as unknown as Record<string, unknown>))
         baseCompile(message, { onError: () => broken.push(key) });

      expect(broken).toEqual([]);
   });
});
