import { formatRows } from 'common/libs/exportRows';
import { literalsOf } from 'common/libs/sqlLiterals';
import { describe, expect, it } from 'vitest';

describe('dates written as SQL', () => {
   it.each([
      // Precision of the column, value, SQL
      [undefined, '2024-05-01 10:30:00', '2024-05-01 10:30:00'],
      [undefined, '2024-05-01 10:30:00.123456', '2024-05-01 10:30:00.123456'],
      [undefined, '2024-05-01 10:30:00.050', '2024-05-01 10:30:00.050'],
      [undefined, '2024-05-01 10:30:00.123456789', '2024-05-01 10:30:00.123456789'],
      [undefined, new Date(2024, 4, 1, 10, 30), '2024-05-01 10:30:00'],
      [undefined, new Date(2024, 4, 1, 10, 30, 0, 250), '2024-05-01 10:30:00.25'],
      [null, '2024-05-01 10:30:00.123456', '2024-05-01 10:30:00.123456'],
      [0, '2024-05-01 10:30:00', '2024-05-01 10:30:00'],
      [3, '2024-05-01 10:30:00.500', '2024-05-01 10:30:00.500'],
      [3, new Date(2024, 4, 1, 10, 30, 0, 500), '2024-05-01 10:30:00.500'],
      [6, '2024-05-01 10:30:00.123456', '2024-05-01 10:30:00.123456'],
      [undefined, 'infinity', 'infinity']
   ])('keep the digits of the seconds (precision %s, %s)', (datePrecision, val, text) => {
      const field = { type: 'TIMESTAMP', datePrecision };
      expect(literalsOf('pg').ofColumn(val, field)).toBe(`'${text}'`);
      expect(formatRows({ type: 'sql', content: [{ at: val }], table: 't', client: 'pg', fields: { at: field } }))
         .toBe(`INSERT INTO "t" ("at") VALUES ('${text}');`);
   });

   // SQLite has the text that was written, whatever the type of the column
   it.each([
      ['DATE', '2024-05-01 10:30:00'], ['DATE', '2024-05'], ['DATETIME', '2024-05-01'], ['DATETIME', '2024-05-01T10:30:00'], ['DATETIME', '2024-05-01 10:30:00.500']
   ])('keep their text (%s %s)', (type, val) => {
      expect(literalsOf('sqlite').ofColumn(val, { type })).toBe(`'${val}'`);
   });

   // Converted to the local time and without the offset, they would be another instant
   it.each([
      ['mssql', 'DATETIMEOFFSET', 7, '2024-05-01 10:30:00.1234567 +00:00', 'N\'2024-05-01T10:30:00.1234567+00:00\''],
      ['mssql', 'DATETIMEOFFSET', undefined, '2024-05-01 10:30:00 +05:30', 'N\'2024-05-01T10:30:00+05:30\''],
      ['pg', 'TIMESTAMP WITH TIME ZONE', 6, '2024-05-01 10:30:00.1234+00', '\'2024-05-01 10:30:00.1234+00\''],
      ['duckdb', 'TIMESTAMP WITH TIME ZONE', null, '2024-05-01 10:30:00-03:30', '\'2024-05-01 10:30:00-03:30\''],
      ['sqlite', 'DATETIME', null, '2024-05-01T10:30:00.5Z', '\'2024-05-01T10:30:00.5Z\'']
   ] as const)('keep their offset (%s %s, precision %s, %s)', (client, type, datePrecision, val, sql) => {
      expect(literalsOf(client).ofColumn(val, { type, datePrecision })).toBe(sql);
   });
});
