import { TableField } from 'common/interfaces/antares';
import { resultColumns, sortedQuery, withWrittenColumns } from 'common/libs/sortedQuery';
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

   const written = (names: string[], version?: string) => ({ columns: names.map(alias => ({ alias, orgName: alias })), version });

   it('names the columns of the subquery where names can\'t be repeated', () => {
      const query = 'SELECT TOP 5 a, b, c FROM t';
      expect(sortedQuery(query, 'mssql', 3, 'desc', written(['a', 'A', 'x]y'])))
         .toBe(`SELECT * FROM (\n${query}\n) antares_sorted ([a], [A_2], [x]]y]) ORDER BY 3 DESC`);
      expect(sortedQuery(query, 'mssql', 3, 'desc', { columns: [{ alias: '(No column name)', orgName: '' }] }))
         .toBe(`SELECT * FROM (\n${query}\n) antares_sorted ([(No column name)]) ORDER BY 3 DESC`);
      expect(sortedQuery('SELECT FIRST 5 a, b * 2 FROM t', 'firebird', 1, 'asc', written(['A', 'MULTIPLY'])))
         .toBe('SELECT * FROM (\nSELECT FIRST 5 a, b * 2 FROM t\n) antares_sorted ("A", "MULTIPLY") ORDER BY 1 ASC');

      const limited = 'SELECT a.id, b.id FROM a, b LIMIT 5';
      for (const client of ['mysql', 'maria'] as const) {
         expect(sortedQuery(limited, client, 2, 'asc', written(['id', 'id'], '10.3.39')))
            .toBe(`WITH antares_sorted (\`id\`, \`id_2\`) AS (\n${limited}\n)\nSELECT * FROM antares_sorted ORDER BY 2 ASC`);
      }
      // Two columns of the same table: the client already numbered the second one
      expect(sortedQuery(limited, 'mysql', 2, 'asc', written(['id', 'id_2'], '8.4.0'))).toContain('(`id`, `id_2`)');
      expect(sortedQuery(limited, 'mysql', 2, 'asc', written(['id', 'id'], '5.7.44')))
         .toBe(`(${limited})\nUNION ALL (SELECT NULL, NULL FROM DUAL WHERE FALSE) ORDER BY 2 ASC`);
   });

   it('keeps the names of the subquery within the limit of the engine', () => {
      const long = 'x'.repeat(80);
      expect(sortedQuery('SELECT 1 LIMIT 1', 'mysql', 1, 'asc', written([long, long], '8.0')))
         .toContain(`(\`${'x'.repeat(64)}\`, \`${'x'.repeat(62)}_2\`)`);
   });

   it('leaves the query simple when the names are not needed', () => {
      expect(sortedQuery('SELECT a, b FROM t LIMIT 1', 'mysql', 1, 'asc', written(['a', 'b'], '5.7'))).toBe('SELECT * FROM (\nSELECT a, b FROM t LIMIT 1\n) antares_sorted ORDER BY 1 ASC');
      expect(sortedQuery('SELECT a, a FROM t LIMIT 1', 'pg', 1, 'asc', written(['a', 'a']))).toBe('SELECT * FROM (\nSELECT a, a FROM t LIMIT 1\n) antares_sorted ORDER BY 1 ASC');
      expect(sortedQuery('SELECT a, a FROM t', 'mysql', 1, 'asc', written(['a', 'a']))).toBe('SELECT a, a FROM t\nORDER BY 1 ASC');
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

describe('withWrittenColumns', () => {
   const field = (alias: string, tableAlias: string = null, type = 'INT') => ({ name: alias, alias, table: tableAlias, tableAlias, type }) as TableField;
   const result = (fields: TableField[], rows: Record<string, unknown>[]) => ({ fields, rows, keys: [] as [] });

   it('gives the sorted rows the columns of the query as written', () => {
      const written = result([field('id', 'a'), field('id', 'b'), field('kind', 'b', 'ENUM'), field('COUNT(*)', '')], [{ 'a.id': 1, 'b.id': 2, 'b.kind': 'x', '.COUNT(*)': 3 }]);
      const s = 'antares_sorted';
      const sorted = result(
         [field('id', s), field('id_2', s), field('kind', s, 'CHAR'), field('COUNT(*)', s)],
         [{ [`${s}.id`]: 4, [`${s}.id_2`]: 5, [`${s}.kind`]: 'y', [`${s}.COUNT(*)`]: 6 }]
      );
      const { fields, rows } = withWrittenColumns(sorted, resultColumns(written));
      expect(fields).toEqual(written.fields);
      expect(rows).toEqual([{ 'a.id': 4, 'b.id': 5, 'b.kind': 'y', '.COUNT(*)': 6 }]);
      expect(Object.keys(rows[0])).toEqual(Object.keys(written.rows[0]));
   });

   it('leaves the result alone when the columns can\'t be matched', () => {
      const written = resultColumns(result([field('id', 'a'), field('id', 'b')], [{ 'a.id': 1, 'b.id': 2 }]));
      const other = result([field('id')], [{ id: 1 }]);
      expect(withWrittenColumns(other, written)).toBe(other);
      const unknown = result([field('id'), field('n')], [{ id: 1, x: 2 }]);
      expect(withWrittenColumns(unknown, written)).toBe(unknown);
   });
});
