import { TableField } from 'common/interfaces/antares';
import { restoreColumnNames, sortedQuery } from 'common/libs/sortedQuery';
import { describe, expect, it } from 'vitest';

describe('sortedQuery', () => {
   it('adds an ORDER BY by column position', () => {
      expect(sortedQuery('SELECT * FROM t', 'mysql', 2, 'desc')).toBe('SELECT * FROM t\nORDER BY 2 DESC');
      expect(sortedQuery('  select a, b from t where a = 1;  ', 'pg', 1, 'asc')).toBe('select a, b from t where a = 1\nORDER BY 1 ASC');
   });

   it('replaces the ORDER BY of the query', () => {
      expect(sortedQuery('SELECT * FROM t ORDER BY a DESC, b', 'pg', 3, 'asc')).toBe('SELECT * FROM t\nORDER BY 3 ASC');
      expect(sortedQuery('SELECT a FROM t UNION SELECT b FROM u ORDER BY 1', 'sqlite', 1, 'desc')).toBe('SELECT a FROM t UNION SELECT b FROM u\nORDER BY 1 DESC');
   });

   it('ignores ORDER BY and LIMIT inside subqueries, strings, identifiers and comments', () => {
      expect(sortedQuery('SELECT (SELECT x FROM u ORDER BY x LIMIT 1) AS y, \'order by\' FROM t -- limit 5', 'pg', 1, 'asc'))
         .toBe('SELECT (SELECT x FROM u ORDER BY x LIMIT 1) AS y, \'order by\' FROM t\nORDER BY 1 ASC');
      expect(sortedQuery('SELECT `limit`, t.order FROM t', 'mysql', 1, 'asc')).toBe('SELECT `limit`, t.order FROM t\nORDER BY 1 ASC');
      expect(sortedQuery('SELECT SUM(x) OVER (ORDER BY y ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) FROM t', 'pg', 1, 'asc'))
         .toBe('SELECT SUM(x) OVER (ORDER BY y ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) FROM t\nORDER BY 1 ASC');
   });

   it('sorts a query limiting its rows as a subquery, to keep the same rows', () => {
      const wrapped = (sql: string) => `SELECT * FROM (\n${sql}\n) antares_sorted ORDER BY 2 ASC`;

      expect(sortedQuery('SELECT * FROM t ORDER BY a LIMIT 10', 'mysql', 2, 'asc')).toBe(wrapped('SELECT * FROM t ORDER BY a LIMIT 10'));
      expect(sortedQuery('SELECT * FROM t OFFSET 5', 'pg', 2, 'asc')).toBe(wrapped('SELECT * FROM t OFFSET 5'));
      expect(sortedQuery('SELECT * FROM t ORDER BY a FETCH FIRST 10 ROWS ONLY', 'pg', 2, 'asc')).toBe(wrapped('SELECT * FROM t ORDER BY a FETCH FIRST 10 ROWS ONLY'));
      expect(sortedQuery('SELECT TOP 10 * FROM t ORDER BY a', 'mssql', 2, 'asc')).toBe(wrapped('SELECT TOP 10 * FROM t ORDER BY a'));
      expect(sortedQuery('SELECT FIRST 10 * FROM t', 'firebird', 2, 'asc')).toBe(wrapped('SELECT FIRST 10 * FROM t'));
      expect(sortedQuery('SELECT DISTINCT ON (a) a, b FROM t ORDER BY a, b', 'pg', 2, 'asc')).toBe(wrapped('SELECT DISTINCT ON (a) a, b FROM t ORDER BY a, b'));
   });

   it('names the columns of the subquery in SQL Server, that refuses the ones without a name', () => {
      const query = 'SELECT TOP 5 a, b, COUNT(*) FROM t GROUP BY a, b';
      expect(sortedQuery(query, 'mssql', 3, 'desc', ['a', 'A', 'x]y']))
         .toBe(`SELECT * FROM (\n${query}\n) antares_sorted ([a], [A_2], [x]]y]) ORDER BY 3 DESC`);
      // Not needed without a subquery, nor by the other engines
      expect(sortedQuery('SELECT COUNT(*) FROM t', 'mssql', 1, 'asc', ['n'])).toBe('SELECT COUNT(*) FROM t\nORDER BY 1 ASC');
      expect(sortedQuery('SELECT a FROM t LIMIT 1', 'pg', 1, 'asc', ['a'])).toBe('SELECT * FROM (\nSELECT a FROM t LIMIT 1\n) antares_sorted ORDER BY 1 ASC');
   });

   it('doesn\'t take NULLS FIRST of an ORDER BY for a Firebird FIRST', () => {
      expect(sortedQuery('SELECT a FROM t ORDER BY a NULLS FIRST', 'firebird', 1, 'desc')).toBe('SELECT a FROM t\nORDER BY 1 DESC');
   });

   it('sorts the main query of a WITH', () => {
      expect(sortedQuery('WITH x AS (SELECT * FROM t ORDER BY a LIMIT 3) SELECT * FROM x', 'pg', 1, 'asc'))
         .toBe('WITH x AS (SELECT * FROM t ORDER BY a LIMIT 3) SELECT * FROM x\nORDER BY 1 ASC');
      expect(sortedQuery('WITH x AS (SELECT 1 AS a) SELECT TOP 5 * FROM x', 'mssql', 1, 'asc')).toBeNull();
   });

   it('doesn\'t sort statements that are not a plain SELECT', () => {
      expect(sortedQuery('UPDATE t SET a = 1', 'mysql', 1, 'asc')).toBeNull();
      expect(sortedQuery('CALL p()', 'mysql', 1, 'asc')).toBeNull();
      expect(sortedQuery('SHOW TABLES', 'mysql', 1, 'asc')).toBeNull();
      expect(sortedQuery('SELECT * INTO u FROM t', 'mssql', 1, 'asc')).toBeNull();
      expect(sortedQuery('SELECT * FROM t FOR UPDATE', 'pg', 1, 'asc')).toBeNull();
      expect(sortedQuery('SELECT * FROM t FOR JSON AUTO', 'mssql', 1, 'asc')).toBeNull();
   });
});

describe('restoreColumnNames', () => {
   const field = (name: string, alias: string, table: string = null) => ({ name, alias, table, type: 'int' }) as TableField;

   it('gives back the names of the query as written, in the fields and in the rows', () => {
      const written = [field('id', 'id', 'a'), field('id', 'id', 'b'), field('n', 'n', 'b')];
      const sorted = {
         fields: [field('id', 'id', 'a'), field('id_2', 'id_2', 'b'), field('n', 'n', 'b')],
         rows: [{ 'a.id': 1, 'b.id_2': 2, 'b.n': 3 }]
      };
      const { fields, rows } = restoreColumnNames(sorted, written);
      expect(fields).toEqual(written);
      expect(rows).toEqual([{ 'a.id': 1, 'b.id': 2, 'b.n': 3 }]);
      expect(Object.keys(rows[0])).toEqual(['a.id', 'b.id', 'b.n']);
   });

   it('leaves the result alone when nothing changed, or when values would be lost', () => {
      const written = [field('id', 'id', 'a'), field('id', 'id', 'b')];
      const same = { fields: written, rows: [{ 'a.id': 1, 'b.id': 2 }] };
      expect(restoreColumnNames(same, written)).toBe(same);
      // The tables are not known anymore: both columns would be "id"
      const lost = { fields: [field('id', 'id'), field('id_2', 'id_2')], rows: [{ id: 1, id_2: 2 }] };
      expect(restoreColumnNames(lost, written)).toBe(lost);
      const other = { fields: [field('x', 'x')], rows: [{ x: 1 }] };
      expect(restoreColumnNames(other, written)).toBe(other);
   });
});
