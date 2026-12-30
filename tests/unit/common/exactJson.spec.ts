import { isJsonText, rowsWithJsonValues, rowsWithNestedJson } from 'common/libs/exactJson';
import { formatRows } from 'common/libs/exportRows';
import { describe, expect, it } from 'vitest';

const DOC = '{"id": 76561198012345679, "n": 0.12345678901234567890, "small": 1.5}';
const fields = { id: { type: 'INT', datePrecision: 0 }, doc: { type: 'JSONB', datePrecision: 0 }, note: { type: 'TEXT', datePrecision: 0 } };
const row = { id: 1, doc: DOC, note: '{"a": 1}' };

describe('JSON columns in the exports', () => {
   it('are nested in a JSON, with all the digits of their numbers', () => {
      expect(JSON.stringify(rowsWithNestedJson([row], fields, 'pg')))
         .toBe('[{"id":1,"doc":{"id":76561198012345679,"n":0.12345678901234567890,"small":1.5},"note":"{\\"a\\": 1}"}]');
      expect(formatRows({ type: 'json', content: [row], table: 't', client: 'mysql', fields })).toContain('"id": 76561198012345679,');
   });

   it('are arrays in PHP, the numbers that would be rounded as texts', () => {
      expect(rowsWithJsonValues([row], fields, 'pg')[0]).toMatchObject({ doc: { id: '76561198012345679', n: '0.12345678901234567890', small: 1.5 } });
   });

   it('stay as they are when null, not valid, or texts for the engine', () => {
      expect(rowsWithNestedJson([{ doc: null }, { doc: '{no' }], fields, 'pg')).toEqual([{ doc: null }, { doc: '{no' }]);
      expect(rowsWithNestedJson([row], fields, 'sqlite')).toEqual([row]);
   });
});

it.each([
   ['{"a": 1}', true], [' [1, 2]', true], ['"a"', true], ['true', true], ['null', true],
   ['12', false], ['1.50', false], ['{a}', false], ['text', false], ['', false]
])('%s as JSON text: %s', (text, expected) => {
   expect(isJsonText(text)).toBe(expected);
});

it('a JSON that is only a number is quoted in the SQL', () => {
   expect(formatRows({ type: 'sql', content: [{ doc: 12 }], table: 't', client: 'mysql', fields: { doc: { type: 'JSON', datePrecision: 0 } } })).toContain('VALUES (\'12\')');
});
