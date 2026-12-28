import { ClientCode } from 'common/interfaces/antares';
import { SnapshotColumn } from 'common/interfaces/schemaDiff';
import { canonicalDefault, canonicalExpression, canonicalText, canonicalType, isGeneratedName, TextContext } from 'common/libs/schemaDiff/normalize';
import { describe, expect, it } from 'vitest';

const context = (client: ClientCode, schema = 'app', extensionNames?: Record<string, string[]>): TextContext => ({ client, schema, extensionNames });
const column = (type: string, value?: string): SnapshotColumn => ({ name: 'c', type, nullable: true, default: value });

/** Client, what one server writes, what the other one does */
type Pair = [ClientCode, string, string];

describe('texts of views and routines', () => {
   const equal: Pair[] = [
      ['pg', 'SELECT a,\n   b\nFROM t', 'SELECT a, b FROM t'],
      ['pg', 'SELECT a+1 FROM t', 'SELECT a + 1  FROM t'],
      ['pg', 'SELECT * FROM app.t', 'SELECT * FROM t'],
      ['pg', 'SELECT * FROM "app"."T"', 'SELECT * FROM "T"'],
      ['pg', 'SELECT nextval(\'app.s\'::regclass)', 'SELECT nextval(\'s\'::regclass)'],
      ['mysql', 'select `app`.`t`.`id` AS `id` from `app`.`t`', 'select `t`.`id` AS `id` from `t`'],
      ['mssql', 'CREATE   OR ALTER VIEW [app].[v] AS SELECT 1 AS n', 'create view v AS SELECT 1 AS n'],
      ['mssql', 'ALTER PROCEDURE [app].[p] AS SELECT 1', 'CREATE PROC [p] AS SELECT 1'],
      ['sqlite', 'CREATE VIEW "v" AS SELECT 1', 'CREATE VIEW v AS SELECT 1'],
      ['firebird', 'SELECT "ID" FROM T', 'SELECT ID FROM T'],
      ['maria', '(`a` int(11), b BIGINT (20) unsigned) RETURNS int(11)', '(`a` int, b BIGINT unsigned) RETURNS int'],
      ['pg', 'CREATE FUNCTION app.f() LANGUAGE plpgsql AS $$ BEGIN\r\n  RETURN 1; END $$', 'CREATE FUNCTION f() LANGUAGE plpgsql AS $$ BEGIN RETURN 1; END $$'],
      ['pg', 'SELECT 1 -- one  \r\nFROM t', 'SELECT 1 -- one\n  FROM t']
   ];
   it.each(equal)('%s: %s = %s', (client, a, b) => {
      expect(canonicalText(a, context(client))).toBe(canonicalText(b, context(client)));
   });

   const different: Pair[] = [
      ['pg', 'SELECT \'a  b\'', 'SELECT \'a b\''],
      ['maria', '(a tinyint(1), b int(5) zerofill)', '(a tinyint, b int(6) zerofill)'],
      ['pg', 'SELECT 1 -- a  b', 'SELECT 1 -- a b'],
      ['pg', 'SELECT 1 -- a\nFROM t', 'SELECT 1 -- a FROM t'],
      ['pg', 'SELECT * FROM other.t', 'SELECT * FROM t'],
      ['pg', 'SELECT * FROM "T"', 'SELECT * FROM t'],
      ['pg', 'SELECT x.app.t FROM x', 'SELECT x.t FROM x'],
      ['mssql', 'SELECT * FROM [db].[app].[t]', 'SELECT * FROM [db].[t]'],
      ['firebird', 'SELECT "id" FROM T', 'SELECT id FROM T'],
      ['sqlite', 'SELECT a AS Total FROM t', 'SELECT a AS total FROM t'],
      // Where the spaces are part of the program
      ['pg', 'CREATE FUNCTION f() LANGUAGE plpython3u AS $$\nif a:\n  b()\nc()$$', 'CREATE FUNCTION f() LANGUAGE plpython3u AS $$\nif a:\n  b()\n  c()$$']
   ];
   it.each(different)('%s: %s ≠ %s', (client, a, b) => {
      expect(canonicalText(a, context(client))).not.toBe(canonicalText(b, context(client)));
   });

   it('leaves out the schema of what the extensions installed, wherever they are', () => {
      const text = 'SELECT a::public.citext OPERATOR(public.=) b FROM public.t';
      const dev = canonicalText(text, context('pg', 'dev', { public: ['citext', '='] }));
      expect(dev).toBe(canonicalText('SELECT a::ext.citext OPERATOR(ext.=) b FROM public.t', context('pg', 'dev', { ext: ['citext', '='] })));
      expect(dev).not.toBe(canonicalText('SELECT a::citext OPERATOR(=) b FROM t', context('pg', 'dev')));
   });
});

describe('parentheses of MySQL and MariaDB', () => {
   const equal: Pair[] = [
      ['mysql', '((`a` > 0) and (`b` <> 7))', '`a` > 0 and `b` <> 7'],
      ['mysql', '(((`a` + `b`) + `c`) * 2)', '(`a` + `b` + `c`) * 2'],
      ['mysql', '((`a` = 1) or ((`b` = 2) and (`c` is not null)))', '`a` = 1 or `b` = 2 and `c` is not null'],
      ['mysql', '(case when (`a` > 0) then (`b` + 1) else 0 end)', 'case when `a` > 0 then `b` + 1 else 0 end'],
      ['mysql', '(`a` - (`b` * 2))', '`a` - `b` * 2'],
      ['mysql', '((`a` << 1) + 1)', '(`a` << 1) + 1']
   ];
   it.each(equal)('%s: %s = %s', (client, a, b) => {
      expect(canonicalExpression(a, context(client))).toBe(canonicalExpression(b, context(client)));
   });

   const different: Pair[] = [
      ['mysql', '(`a` = 1 or `b` = 2) and `c` = 3', '`a` = 1 or `b` = 2 and `c` = 3'],
      ['mysql', '`a` - (`b` - `c`)', '`a` - `b` - `c`'],
      ['mysql', '`a` / (`b` * `c`)', '`a` / `b` * `c`'],
      ['mysql', 'not (`a` and `b`)', 'not `a` and `b`'],
      ['mysql', '`a` << (1 + 1)', '(`a` << 1) + 1'],
      ['mysql', '-(`a` + 1)', '-`a` + 1'],
      ['mysql', '`a` between 1 and (`b` and `c`)', '`a` between 1 and `b` and `c`'],
      ['mysql', '(`a` || `b`) and `c`', '`a` || `b` and `c`'],
      ['mysql', '`a` in (1)', '`a` in (2)'],
      ['mysql', 'f(`a`)', 'f `a`']
   ];
   it.each(different)('%s: %s ≠ %s', (client, a, b) => {
      expect(canonicalExpression(a, context(client))).not.toBe(canonicalExpression(b, context(client)));
   });

   it('of the views too, not the ones of the routines', () => {
      const text = (sql: string) => canonicalText(sql, context('mysql'));
      expect(text('select `t`.`a` AS `a` from (`t` join `u` on((`t`.`a` = `u`.`a`))) where ((`t`.`a` > 0) and (`t`.`b` = _utf8mb4\'x\'))'))
         .toBe(text('select `t`.`a` AS `a` from (`t` join `u` on(`t`.`a` = `u`.`a`)) where `t`.`a` > 0 and `t`.`b` = \'x\''));
      expect(text('select (select max(`a`) from `t`) AS `m`')).not.toBe(text('select select max(`a`) from `t` AS `m`'));
      expect(text('BEGIN SET a = (1); END')).not.toBe(text('BEGIN SET a = 1; END'));
   });
});

describe('expressions', () => {
   const equal: Pair[] = [
      ['mysql', 'concat(`a`, \'\\\'x\\\'\')', 'concat(`a`, \'\'\'x\'\'\')'],
      ['mysql', '(`a` > 0)', '`a` > 0'],
      ['mysql', '(`a` = _utf8mb4\'x\')', '`a` = \'x\''],
      ['mssql', '([a]>(0))', '([a] > (0))'],
      ['pg', '((a > 0))', 'A > 0'],
      ['pg', '(lower((name)::text) = app.f(1))', 'lower((name)::text) = f(1)']
   ];
   it.each(equal)('%s: %s = %s', (client, a, b) => {
      expect(canonicalExpression(a, context(client))).toBe(canonicalExpression(b, context(client)));
   });

   const different: Pair[] = [
      ['pg', '(a > 0) AND (b > 0)', 'a > 0 AND b > 0'],
      ['pg', 'a > 0', 'a >= 0'],
      ['pg', '"A" > 0', 'a > 0'],
      ['mysql', '`a` = \'X\'', '`a` = \'x\'']
   ];
   it.each(different)('%s: %s ≠ %s', (client, a, b) => {
      expect(canonicalExpression(a, context(client))).not.toBe(canonicalExpression(b, context(client)));
   });
});

describe('types', () => {
   const equal: Pair[] = [
      ['mysql', 'int(11)', 'INT'],
      ['mysql', 'bigint(20) unsigned', 'bigint unsigned'],
      ['maria', 'tinyint(4)', 'tinyint'],
      ['mysql', 'year(4)', 'year'],
      ['mysql', 'geometrycollection', 'geomcollection'],
      ['mssql', 'nvarchar(50)', 'NVARCHAR(50)'],
      ['sqlite', 'varchar (50)', 'VARCHAR(50)'],
      ['pg', 'app.mood', 'mood']
   ];
   it.each(equal)('%s: %s = %s', (client, a, b) => {
      expect(canonicalType(a, context(client))).toBe(canonicalType(b, context(client)));
   });

   const different: Pair[] = [
      ['mysql', 'tinyint(1)', 'tinyint'],
      ['mysql', 'int(5) unsigned zerofill', 'int(6) unsigned zerofill'],
      ['mysql', 'int unsigned', 'int'],
      ['mysql', 'enum(\'a\',\'b\')', 'enum(\'A\',\'b\')'],
      ['sqlite', 'INT', 'INTEGER'],
      ['pg', '"Mood"', 'mood'],
      ['pg', 'numeric(10,2)', 'numeric(10,3)']
   ];
   it.each(different)('%s: %s ≠ %s', (client, a, b) => {
      expect(canonicalType(a, context(client))).not.toBe(canonicalType(b, context(client)));
   });
});

describe('defaults', () => {
   type Case = [ClientCode, string, string | undefined, string | undefined];
   const equal: Case[] = [
      ['mysql', 'datetime', 'CURRENT_TIMESTAMP', 'current_timestamp()'],
      ['mysql', 'datetime(3)', 'CURRENT_TIMESTAMP(3)', 'now(3)'],
      ['mysql', 'int', '0', '\'0\''],
      ['mysql', 'decimal(10,2)', '0.00', '0'],
      ['maria', 'varchar(5)', 'NULL', undefined],
      ['pg', 'timestamp with time zone', 'now()', 'CURRENT_TIMESTAMP'],
      ['pg', 'text', '\'x\'::text', '\'x\'::character varying'],
      ['pg', 'integer', '\'-1\'::integer', '-1'],
      ['mssql', 'int', '((0))', '(0)'],
      ['mssql', 'datetime', '(getdate())', '(GETDATE())'],
      ['mssql', 'varchar(10)', '(\'x\')', '(N\'x\')'],
      ['duckdb', 'VARCHAR', 'CAST(\'x\' AS VARCHAR)', '\'x\''],
      ['firebird', 'INTEGER', 'default 0', 'DEFAULT 0']
   ];
   it.each(equal)('%s %s: %s = %s', (client, type, a, b) => {
      expect(canonicalDefault(column(type, a), context(client))).toBe(canonicalDefault(column(type, b), context(client)));
   });

   const different: Case[] = [
      ['mssql', 'datetime', '(getdate())', '(getutcdate())'],
      ['mssql', 'nvarchar(10)', '(\'ж\')', '(N\'ж\')'], // Without the N it's a question mark
      ['mysql', 'datetime(3)', 'CURRENT_TIMESTAMP(3)', 'CURRENT_TIMESTAMP'],
      ['pg', 'timestamp', 'now()', 'clock_timestamp()'],
      ['pg', 'text', '\'\'::text', undefined],
      ['pg', 'text', '\'NULL\'::text', undefined],
      ['mysql', 'varchar(5)', '\'0.0\'', '\'0\''],
      ['mysql', 'varchar(5)', '\'A\'', '\'a\''],
      ['pg', 'text', '\'a\'::text || \'b\'', '\'a\'']
   ];
   it.each(different)('%s %s: %s ≠ %s', (client, type, a, b) => {
      expect(canonicalDefault(column(type, a), context(client))).not.toBe(canonicalDefault(column(type, b), context(client)));
   });
});

describe('names chosen by the server', () => {
   type Case = [ClientCode, 'index' | 'primary' | 'foreign' | 'check', string, string[], string, boolean];
   it.each<Case>([
      ['pg', 'primary', 'users', ['id'], 'users_pkey', true],
      ['pg', 'primary', 'users', ['id'], 'pk_users', false],
      ['pg', 'index', 'users', ['a', 'b'], 'users_a_b_idx', true],
      ['pg', 'index', 'users', ['a'], 'users_a_key1', true],
      ['pg', 'index', 'users', ['a'], 'users_b_idx', false],
      ['pg', 'foreign', 'users', ['a'], 'users_a_fkey', true],
      ['pg', 'check', 'users', [], 'users_a_check', true],
      ['firebird', 'foreign', 'T', ['A'], 'INTEG_12', true],
      ['firebird', 'foreign', 'T', ['A'], 'FK_T', false],
      ['mysql', 'foreign', 'users', ['a'], 'users_ibfk_1', true],
      ['mysql', 'check', 'users', [], 'users_chk_1', true],
      ['maria', 'check', 'users', [], 'CONSTRAINT_1', true],
      ['mysql', 'index', 'users', ['a'], 'a_2', true],
      ['mysql', 'index', 'users', ['a'], 'idx_a', false],
      ['duckdb', 'check', 'users', ['a'], 'anything', true],
      ['mssql', 'primary', 'users', ['id'], 'PK_users', false]
   ])('%s %s of %s %j: %s is %s', (client, kind, table, columns, name, expected) => {
      expect(isGeneratedName(client, kind, table, columns, name)).toBe(expected);
   });
});
