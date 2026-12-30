import { formatRows } from 'common/libs/exportRows';
import { valueToSqlString } from 'common/libs/sqlUtils';
import * as pg from 'pg';
import { describe, expect, it } from 'vitest';

import { formatCellValue } from '../../../src/renderer/libs/cellText';
import { columnValues } from '../../../src/renderer/libs/columnValues';
import { offlineClient } from '../../helpers/offlineClient';

/** Values as the driver gives them, and the array PostgreSQL has to read */
const cases: [string, unknown[], string][] = [
   ['numbers', [1, null, 2.5], '{1,NULL,2.5}'],
   ['no elements', [], '{}'],
   ['texts', ['a', '', 'NULL', null], '{"a","","NULL",NULL}'],
   ['quotes and backslashes', ['it\'s', 'say "hi"', 'C:\\temp'], '{"it\'s","say \\"hi\\"","C:\\\\temp"}'],
   ['line breaks and tabs', ['a\nb\tc'], '{"a\nb\tc"}'],
   ['brackets', ['[x]', '{y}'], '{"[x]","{y}"}'],
   ['numbers JSON does not have', ['NaN', '-Infinity', 1.5], '{NaN,-Infinity,1.5}'],
   ['more dimensions', [[1, 2], [3, 4]], '{{1,2},{3,4}}'],
   ['JSON', [{ a: [1, 'x'] }], '{"{\\"a\\":[1,\\"x\\"]}"}'],
   ['binary values', [new Uint8Array([1, 255])], '{"\\\\x01ff"}']
];
const quoted = (text: string) => `'${text.replaceAll('\'', '\'\'')}'`;

describe('PostgreSQL arrays', () => {
   it.each(cases)('are written as PostgreSQL reads them: %s', (_, value, text) => {
      // From the grid, that knows the column, and from the export of all the rows, that has only the type of the result
      expect(valueToSqlString({ val: value, client: 'pg', field: { type: 'ARRAY', isArray: true } })).toBe(quoted(text));
      expect(formatRows({ type: 'sql', content: [{ a: value }], table: 't', client: 'pg', fields: { a: { type: 'text', datePrecision: undefined } } }))
         .toBe(`INSERT INTO "t" ("a") VALUES (${quoted(text)});`);
      expect(columnValues([value], 'sql', { type: 'ARRAY' }, 'pg').text).toBe(quoted(text));
      expect(formatCellValue(value as number[], 'ARRAY')).toBe(text);
   });

   it('of types the driver does not know stay as the server writes them', () => {
      expect(valueToSqlString({ val: '{"[x]",it\'s}', client: 'pg', field: { type: 'ARRAY', isArray: true } })).toBe('\'{"[x]",it\'\'s}\'');
   });

   it('in a JSON column are JSON', () => {
      expect(valueToSqlString({ val: [1, 'a'], client: 'pg', field: { type: 'JSONB' } })).toBe('\'[1,"a"]\'');
   });

   it('keep the decimals and dates of the server', () => {
      offlineClient('pg'); // The parsers are set when the client is loaded
      const read = (oid: number, text: string) => pg.types.getTypeParser(oid as Parameters<typeof pg.types.getTypeParser>[0])(text);
      expect(read(1231, '{1.50,12345678901234567890.123,NaN}')).toEqual(['1.50', '12345678901234567890.123', 'NaN']);
      expect(read(1115, '{"2024-01-02 03:04:05.123456",NULL}')).toEqual(['2024-01-02 03:04:05.123456', null]);
      expect(read(1185, '{"2024-01-02 03:04:05+00"}')).toEqual(['2024-01-02 03:04:05+00']);
      expect(read(1182, '{2024-01-02,infinity}')).toEqual(['2024-01-02', 'infinity']);
   });
});
