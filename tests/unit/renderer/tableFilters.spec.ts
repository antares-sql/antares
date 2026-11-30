import { TableField } from 'common/interfaces/antares';
import { TableFilterState } from 'common/interfaces/tableApis';
import { describe, expect, it } from 'vitest';

import { activeFiltersCount, filterRowLabel, filterRowToSql, filterStateToWhere, newFilterRow } from '@/libs/tableFilters';

const fields = [
   { name: 'id', type: 'INT' },
   { name: 'name', type: 'VARCHAR' }
] as TableField[];

describe('filterRowToSql', () => {
   it('escapes quotes in string values (MySQL)', () => {
      expect(filterRowToSql(newFilterRow('name', '=', 'O\'Brien "x"'), 'VARCHAR', 'mysql'))
         .toBe('`name` = "O\\\'Brien \\"x\\""');
   });

   it('doubles quotes in string values (PostgreSQL)', () => {
      expect(filterRowToSql(newFilterRow('name', '=', 'O\'Brien'), 'VARCHAR', 'pg'))
         .toBe('"name" = \'O\'\'Brien\'');
   });

   it('cannot be broken out of with a crafted value', () => {
      expect(filterRowToSql(newFilterRow('name', '=', '\' OR 1=1 --'), 'VARCHAR', 'pg'))
         .toBe('"name" = \'\'\' OR 1=1 --\'');
   });

   it('keeps valid numbers and empties invalid ones', () => {
      expect(filterRowToSql(newFilterRow('id', '>', ' 42 '), 'INT', 'pg')).toBe('"id" > 42');
      expect(filterRowToSql(newFilterRow('id', '=', '1 OR 1=1'), 'INT', 'pg')).toBe('"id" = \'\'');
   });

   it('wraps LIKE values in wildcards', () => {
      expect(filterRowToSql(newFilterRow('name', 'LIKE', 'it\'s'), 'VARCHAR', 'sqlite'))
         .toBe('"name" LIKE \'%it\'\'s%\'');
   });

   it('builds IN lists', () => {
      expect(filterRowToSql(newFilterRow('id', 'IN', '1, 2,x'), 'INT', 'pg')).toBe('"id" IN (1, 2, \'x\')');
      expect(filterRowToSql(newFilterRow('name', 'NOT IN', 'a,b\''), 'VARCHAR', 'pg')).toBe('"name" NOT IN (\'a\', \'b\'\'\')');
   });

   it('builds BETWEEN and NULL checks', () => {
      expect(filterRowToSql({ ...newFilterRow('id', 'BETWEEN', '1'), value2: '9' }, 'INT', 'pg')).toBe('"id" BETWEEN 1 AND 9');
      expect(filterRowToSql(newFilterRow('name', 'IS NULL'), 'VARCHAR', 'pg')).toBe('"name" IS NULL');
   });

   it('escapes the identifier wrapper in field names', () => {
      expect(filterRowToSql(newFilterRow('we"ird', 'IS NOT NULL'), 'VARCHAR', 'pg')).toBe('"we""ird" IS NOT NULL');
   });
});

describe('filterStateToWhere', () => {
   it('skips inactive rows and unknown fields', () => {
      const state: TableFilterState = {
         mode: 'builder',
         raw: '',
         rows: [
            newFilterRow('id', '=', '1'),
            { ...newFilterRow('name', '=', 'a'), active: false },
            newFilterRow('missing', '=', 'a')
         ]
      };
      expect(filterStateToWhere(state, fields, 'pg')).toEqual(['"id" = 1']);
      expect(activeFiltersCount(state)).toBe(2);
   });

   it('wraps a raw WHERE in parentheses and drops trailing semicolons', () => {
      const state: TableFilterState = { mode: 'raw', rows: [], raw: ' id = 1 OR id = 2; ' };
      expect(filterStateToWhere(state, fields, 'pg')).toEqual(['(id = 1 OR id = 2)']);
      expect(activeFiltersCount(state)).toBe(1);
      expect(filterStateToWhere({ ...state, raw: '  ' }, fields, 'pg')).toEqual([]);
   });
});

describe('filterRowLabel', () => {
   it('describes a condition', () => {
      expect(filterRowLabel(newFilterRow('name', 'LIKE', 'abc'))).toBe('name LIKE abc');
      expect(filterRowLabel(newFilterRow('name', 'IS NULL'))).toBe('name IS NULL');
   });
});
