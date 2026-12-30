import { describe, expect, it } from 'vitest';

import { jsonMembers, jsonValues } from '../../../src/main/libs/dataImport/jsonValues';

const split = async (text: string, isArray: boolean, size: number) => {
   const pieces = async function * () {
      for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
   };
   const values: string[] = [];
   for await (const found of jsonValues(pieces(), isArray)) values.push(...found);
   return values;
};

describe('values of a JSON file', () => {
   const values = ['{"a": "}\\"]\\\\", "b": [1, {"c": 2}]}', '12.50', '"a, b"', '[]', 'null', '-1e5', '{}'];

   it.each([1, 2, 3, 7, 1000])('are found in pieces of %i characters', async (size) => {
      expect(await split(` [${values.join(' ,\n')}] \n`, true, size)).toEqual(values);
      expect(await split(values.join('\n'), false, size)).toEqual(values);
   });

   it.each([['[1, 2', true], ['[1] 2', true], ['{"a": 1', false], ['"abc', false], ['1 ]', false]] as [string, boolean][])('refuses %s', async (text, isArray) => {
      await expect(split(text, isArray, 4)).rejects.toThrow('malformed');
   });

   it('are the members of an object, as written', () => {
      expect([...jsonMembers('{ "a" : 1.50 , "\\u00e8":"x", "d": {"n": 0.10} }')]).toEqual([['a', '1.50'], ['è', '"x"'], ['d', '{"n": 0.10}']]);
      expect(jsonMembers('{}').size).toBe(0);
      expect(() => jsonMembers('{"a" 1}')).toThrow('malformed');
   });
});
