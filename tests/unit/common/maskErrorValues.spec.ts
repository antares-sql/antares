import { describe, expect, it } from 'vitest';

import { maskErrorValues } from '../../../src/common/libs/maskErrorValues';

describe('values masked in the errors given to an AI agent', () => {
   it.each([
      ['MySQL duplicate',
         'Duplicate entry \'mario@example.com\' for key \'users.email\'',
         'Duplicate entry \'…\' for key \'users.email\''],
      ['MySQL wrong value',
         'Incorrect integer value: \'Mario Rossi\' for column \'age\' at row 1',
         'Incorrect integer value: \'…\' for column \'age\' at row 1'],
      ['PostgreSQL unique',
         'duplicate key value violates unique constraint "users_email_key"\nDETAIL: Key (email)=(mario@example.com) already exists.',
         'duplicate key value violates unique constraint "users_email_key"\nDETAIL: Key (email)=(…) already exists.'],
      ['PostgreSQL foreign key',
         'Key (customer_id)=(42) is not present in table "customers".',
         'Key (customer_id)=(…) is not present in table "customers".'],
      ['PostgreSQL not null',
         'null value in column "name" violates not-null constraint\nDETAIL: Failing row contains (7, null, mario@example.com).',
         'null value in column "name" violates not-null constraint\nDETAIL: Failing row contains (…).'],
      ['PostgreSQL input syntax',
         'invalid input syntax for type integer: "Mario"',
         'invalid input syntax for type integer: "…"'],
      ['SQL Server duplicate',
         'Violation of UNIQUE KEY constraint \'UQ_users\'. Cannot insert duplicate key in object \'dbo.users\'. The duplicate key value is (mario@example.com).',
         'Violation of UNIQUE KEY constraint \'UQ_users\'. Cannot insert duplicate key in object \'dbo.users\'. The duplicate key value is (…).'],
      ['SQL Server conversion',
         'Conversion failed when converting the varchar value \'Mario\' to data type int.',
         'Conversion failed when converting the varchar value \'…\' to data type int.'],
      ['Firebird unique',
         'violation of PRIMARY or UNIQUE KEY constraint "UQ_USERS" on table "USERS"\nProblematic key value is ("EMAIL" = \'mario@example.com\')',
         'violation of PRIMARY or UNIQUE KEY constraint "UQ_USERS" on table "USERS"\nProblematic key value is ("EMAIL" = \'…\')']
   ])('%s', (_, message, expected) => {
      expect(maskErrorValues(message)).toBe(expected);
   });

   it('leaves names in errors without values', () => {
      for (const message of [
         'UNIQUE constraint failed: users.email',
         'Unknown column \'emial\' in \'field list\'',
         'relation "custmers" does not exist',
         'Table \'shop.custmers\' doesn\'t exist'
      ])
         expect(maskErrorValues(message)).toBe(message);
   });

   it('masks quoted quotes inside a value', () => {
      expect(maskErrorValues('Duplicate entry \'O\'\'Brien\' for key \'name\'')).toBe('Duplicate entry \'…\' for key \'name\'');
   });
});
