import { describe, expect, it } from 'vitest';

import { formatQuery, isKeywordCase } from '@/libs/editor/sql/formatSql';

const oneLine = (sql: string) => sql.replace(/\n\s*/g, ' ');
const query = 'select count(id), cast(x as varchar(10)) from t where a is null';
const upper = { keywordCase: 'upper', indent: '4' } as const;

describe('formatQuery', () => {
   it('writes keywords, functions and data types in upper case', () => {
      expect(oneLine(formatQuery(query, 'postgresql', upper)))
         .toBe('SELECT COUNT(id), CAST(x AS VARCHAR(10)) FROM t WHERE a IS NULL');
   });

   it('writes them in lower case', () => {
      expect(oneLine(formatQuery(query.toUpperCase(), 'mysql', { ...upper, keywordCase: 'lower' })))
         .toBe('select count(ID), cast(X as varchar(10)) from T where A is null');
   });

   it('keeps them as written', () => {
      expect(oneLine(formatQuery('Select a From t', 'sql', { ...upper, keywordCase: 'preserve' }))).toBe('Select a From t');
   });

   it('leaves identifiers and strings alone', () => {
      expect(oneLine(formatQuery('select "Name", \'abc\' from MyTable', 'postgresql', upper)))
         .toBe('SELECT "Name", \'abc\' FROM MyTable');
   });

   it('indents with the editor indentation', () => {
      expect(formatQuery('select a from t', 'sql', { ...upper, indent: '2' })).toBe('SELECT\n  a\nFROM\n  t');
      expect(formatQuery('select a from t', 'sql', upper)).toBe('SELECT\n    a\nFROM\n    t');
      expect(formatQuery('select a from t', 'sql', { ...upper, indent: 'tab' })).toBe('SELECT\n\ta\nFROM\n\tt');
   });
});

describe('isKeywordCase', () => {
   it('accepts only the formatter cases', () => {
      expect(['upper', 'lower', 'preserve'].every(isKeywordCase)).toBe(true);
      expect(isKeywordCase('UPPER')).toBe(false);
      expect(isKeywordCase(undefined)).toBe(false);
   });
});
