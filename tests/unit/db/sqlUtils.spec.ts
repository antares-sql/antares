import { escapeAndQuote, querySplitter, removeComments, valueToSqlString } from 'common/libs/sqlUtils';
import { describe, expect, it } from 'vitest';

const tricky = 'it\'s "quoted" \\ back\nslash';

describe('escapeAndQuote', () => {
   it('uses backslash escapes for MySQL/MariaDB', () => {
      expect(escapeAndQuote(tricky, 'mysql')).toBe('"it\\\'s \\"quoted\\" \\\\ back\\nslash"');
      expect(escapeAndQuote('plain', 'maria')).toBe('"plain"');
   });

   it.each(['pg', 'sqlite', 'firebird'] as const)('uses standard SQL quoting for %s (backslash is literal)', client => {
      expect(escapeAndQuote(tricky, client)).toBe('\'it\'\'s "quoted" \\ back\nslash\'');
   });
});

describe('valueToSqlString', () => {
   it('quotes text values for the dump of each engine', () => {
      expect(valueToSqlString({ val: tricky, client: 'pg', field: { type: 'CHARACTER VARYING' } })).toBe('\'it\'\'s "quoted" \\ back\nslash\'');
      expect(valueToSqlString({ val: 'x', client: 'mysql', field: { type: 'VARCHAR' } })).toBe('"x"');
      expect(valueToSqlString({ val: null, client: 'pg', field: { type: 'TEXT' } })).toBe('NULL');
   });

   it('writes binary, BIT and Unicode values with the literals of each engine', () => {
      const bytes = new Uint8Array([0, 255]);
      expect(valueToSqlString({ val: bytes, client: 'mysql', field: { type: 'BLOB' } })).toBe('X\'00FF\'');
      expect(valueToSqlString({ val: bytes, client: 'pg', field: { type: 'BYTEA' } })).toBe('decode(\'00FF\', \'hex\')');
      expect(valueToSqlString({ val: bytes, client: 'mssql', field: { type: 'VARBINARY(MAX)' } })).toBe('0x00FF');
      expect(valueToSqlString({ val: 1, client: 'mssql', field: { type: 'BIT' } })).toBe('1');
      expect(escapeAndQuote('it\'s ✓', 'mssql')).toBe('N\'it\'\'s ✓\'');
   });

   // #667: a Julian day was formatted as milliseconds since 1970
   it('keeps numeric SQLite dates as numbers', () => {
      expect(valueToSqlString({ val: 2459067.57491964, client: 'sqlite', field: { type: 'DATETIME' } })).toBe('2459067.57491964');
      expect(valueToSqlString({ val: 1596671273, client: 'sqlite', field: { type: 'DATE' } })).toBe('1596671273');
      expect(valueToSqlString({ val: '2020-08-06 01:47:53', client: 'sqlite', field: { type: 'DATETIME' } })).toBe('\'2020-08-06 01:47:53\'');
   });

   it('keeps the microseconds of DATETIME(6) values (moment truncated them to milliseconds)', () => {
      const field = { type: 'DATETIME', datePrecision: 6 };
      expect(valueToSqlString({ val: '2024-01-05 10:20:30.123456', client: 'pg', field })).toBe('\'2024-01-05 10:20:30.123456\'');
      expect(valueToSqlString({ val: '2024-01-05 10:20:30.123456', client: 'pg', field: { ...field, datePrecision: 3 } })).toBe('\'2024-01-05 10:20:30.123\'');
   });

   it('writes numbers with the digits they were read with', () => {
      const sql = (val: unknown, type: string, client: 'mysql' | 'pg' | 'sqlite' = 'pg') => valueToSqlString({ val, client, field: { type } });
      expect(sql('12345678901234567890.0123456789', 'DECIMAL', 'mysql')).toBe('12345678901234567890.0123456789');
      expect(sql('1.50', 'DECIMAL', 'mysql')).toBe('1.50');
      expect(sql(0.1, 'DOUBLE PRECISION')).toBe('0.1');
      expect(sql(1.7976931348623157e308, 'DOUBLE PRECISION')).toBe('1.7976931348623157e+308');
      expect(sql('18446744073709551615', 'BIGINT', 'mysql')).toBe('18446744073709551615');
   });

   it('quotes what is not a number in a numeric column', () => {
      const sql = (val: unknown, type: string, client: 'pg' | 'sqlite') => valueToSqlString({ val, client, field: { type } });
      expect(sql('$1,234.50', 'MONEY', 'pg')).toBe('\'$1,234.50\'');
      expect(sql(NaN, 'DOUBLE PRECISION', 'pg')).toBe('\'NaN\'');
      expect(sql('NaN', 'NUMERIC', 'pg')).toBe('\'NaN\'');
      expect(sql('1 or 2', 'REAL', 'sqlite')).toBe('\'1 or 2\'');
      // How SQLite reads the infinities: the text Infinity is another value there
      expect(sql('-9e999', 'REAL', 'sqlite')).toBe('-9e999');
      expect(sql('Infinity', 'REAL', 'sqlite')).toBe('\'Infinity\'');
   });

   it('leaves zero and impossible dates as they are', () => {
      expect(valueToSqlString({ val: '0000-00-00', client: 'pg', field: { type: 'DATE' } })).toBe('0000-00-00');
      expect(valueToSqlString({ val: '0000-00-00 00:00:00', client: 'pg', field: { type: 'DATETIME' } })).toBe('\'0000-00-00 00:00:00\'');
   });
});

describe('querySplitter (PostgreSQL dollar quoting)', () => {
   /** What a query tab sends: comments removed, then split */
   const split = (sql: string) => querySplitter(removeComments(sql), 'pg');
   const count = (text: string, token: string) => text.split(token).length - 1;

   // #1003: every character after the first one was followed by the tag ("C$$E$$T$$...")
   it.each(['$$', '$body$'])('keeps a plpgsql function quoted with %s intact', tag => {
      const sql = `CREATE FUNCTION get_userid(username text) RETURNS int
AS ${tag}
#print_strict_params on
DECLARE
userid int;
BEGIN
    SELECT users.userid INTO STRICT userid
        FROM users WHERE users.username = get_userid.username;
    RETURN userid;
END;
${tag} LANGUAGE plpgsql;
SELECT get_userid('x');`;

      const queries = split(sql);
      expect(queries).toHaveLength(2);
      expect(queries[0]).toMatch(/^CREATE FUNCTION get_userid\(username text\) RETURNS int\s+AS /);
      expect(queries[0].endsWith(`${tag} LANGUAGE plpgsql;`)).toBe(true);
      expect(count(queries[0], tag)).toBe(2);
      expect(queries[1]).toBe('SELECT get_userid(\'x\');');
   });

   it('ignores dollar signs inside regular strings', () => {
      expect(split('UPDATE users SET pwd = \'$2b$12$abc;def\' WHERE id = 1; SELECT 1;'))
         .toEqual(['UPDATE users SET pwd = \'$2b$12$abc;def\' WHERE id = 1;', 'SELECT 1;']);
   });

   // String literals must reach the server unchanged (whitespace after ";", comment markers)
   it('keeps whitespace after a semicolon inside a string', () => {
      expect(split('INSERT INTO t VALUES (\'a;\n   b\');')).toEqual(['INSERT INTO t VALUES (\'a;\n   b\');']);
   });

   it('keeps comment markers inside strings', () => {
      expect(split('SELECT \'a /* b */ c\' AS x, \'--d\' AS y;')).toEqual(['SELECT \'a /* b */ c\' AS x, \'--d\' AS y;']);
   });
});
