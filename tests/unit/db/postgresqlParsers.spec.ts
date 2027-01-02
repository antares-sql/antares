import { describe, expect, it } from 'vitest';

import { unqualifiedRoutine } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLParsers';

describe('PostgreSQL unqualifiedRoutine', () => {
   it('removes the schema from the header only', () => {
      expect(unqualifiedRoutine('CREATE OR REPLACE FUNCTION shop.f(a integer)\n AS $$ SELECT shop.f(1) $$', 'shop'))
         .toBe('CREATE OR REPLACE FUNCTION f(a integer)\n AS $$ SELECT shop.f(1) $$');
      expect(unqualifiedRoutine('CREATE OR REPLACE PROCEDURE "My ""shop"".x"."P r"()', '"My ""shop"".x"'))
         .toBe('CREATE OR REPLACE PROCEDURE "P r"()');
      expect(unqualifiedRoutine('CREATE OR REPLACE FUNCTION shop2.f()', 'shop')).toBe('CREATE OR REPLACE FUNCTION shop2.f()');
   });
});
