import { formatRows } from 'common/libs/exportRows';
import { valueToSqlString } from 'common/libs/sqlUtils';
import { describe, expect, it } from 'vitest';

describe('dates written as SQL', () => {
   it.each([
      // Precision of the column, value, SQL
      [undefined, '2024-05-01 10:30:00', '2024-05-01 10:30:00'],
      [undefined, '2024-05-01 10:30:00.123456', '2024-05-01 10:30:00.123456'],
      [undefined, '2024-05-01 10:30:00.050', '2024-05-01 10:30:00.05'],
      [undefined, '2024-05-01 10:30:00.123456789', '2024-05-01 10:30:00.123456789'],
      [undefined, new Date(2024, 4, 1, 10, 30), '2024-05-01 10:30:00'],
      [undefined, new Date(2024, 4, 1, 10, 30, 0, 250), '2024-05-01 10:30:00.25'],
      [null, '2024-05-01 10:30:00.123456', '2024-05-01 10:30:00.123456'],
      [0, '2024-05-01 10:30:00', '2024-05-01 10:30:00'],
      [3, '2024-05-01 10:30:00.5', '2024-05-01 10:30:00.500'],
      [6, '2024-05-01 10:30:00.123456', '2024-05-01 10:30:00.123456'],
      [undefined, 'infinity', 'infinity']
   ])('keep the digits of the seconds (precision %s, %s)', (datePrecision, val, text) => {
      const field = { type: 'TIMESTAMP', datePrecision };
      expect(valueToSqlString({ val, client: 'pg', field })).toBe(`'${text}'`);
      expect(formatRows({ type: 'sql', content: [{ at: val }], table: 't', client: 'pg', fields: { at: field } }))
         .toBe(`INSERT INTO "t" ("at") VALUES ('${text}');`);
   });

   // Converted to the local time and without the offset, they would be another instant
   it.each([
      ['mssql', 'DATETIMEOFFSET', 7, '2024-05-01 10:30:00.1234567 +00:00', 'N\'2024-05-01 10:30:00.1234567 +00:00\''],
      ['mssql', 'DATETIMEOFFSET', undefined, '2024-05-01 10:30:00 +05:30', 'N\'2024-05-01 10:30:00 +05:30\''],
      ['pg', 'TIMESTAMP WITH TIME ZONE', 6, '2024-05-01 10:30:00.1234+00', '\'2024-05-01 10:30:00.1234+00\''],
      ['duckdb', 'TIMESTAMP WITH TIME ZONE', null, '2024-05-01 10:30:00-03:30', '\'2024-05-01 10:30:00-03:30\''],
      ['sqlite', 'DATETIME', null, '2024-05-01T10:30:00.5Z', '\'2024-05-01T10:30:00.5Z\'']
   ] as const)('keep their offset (%s %s, precision %s, %s)', (client, type, datePrecision, val, sql) => {
      expect(valueToSqlString({ val, client, field: { type, datePrecision } })).toBe(sql);
   });
});
