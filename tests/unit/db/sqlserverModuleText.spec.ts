import { describe, expect, it } from 'vitest';

import { changeModule, changeTrigger, changeView, moduleHeader, triggerHeader, viewBody, viewHeader } from '../../../src/main/libs/db/engines/sqlserver/moduleText';

const parts = (sql: string) => {
   const header = moduleHeader(sql);
   return header && {
      parameters: header.parameters.map(({ name, declared, default: value }) => [name, declared, ...(value === undefined ? [] : [value])]),
      ...(header.returns ? { returns: sql.slice(header.returns.start, header.returns.end) } : {}),
      body: sql.slice(header.body)
   };
};

describe('moduleHeader', () => {
   it.each([
      ['CREATE PROC p AS SELECT 1 AS a', [], 'SELECT 1 AS a'],
      ['CREATE PROCEDURE [a AS b].[p;1];1 @a INT AS SELECT 1', [['@a', 'INT']], 'SELECT 1'],
      ['-- PROCEDURE x AS\ncreate proc p(@a as int=1,@b as sysname)with execute as owner as exec q', [['@a', 'int', '1'], ['@b', 'sysname']], 'exec q'],
      ['CREATE PROC p @c AS DECIMAL(10, 2) = -1.5 OUTPUT, @d DATE = NULL OUT FOR REPLICATION AS SELECT 1', [['@c', 'DECIMAL(10, 2)', '-1.5'], ['@d', 'DATE', 'NULL']], 'SELECT 1'],
      ['CREATE PROC p @l s.ids READONLY, @cur CURSOR VARYING OUTPUT, @n int NOT NULL = 3 WITH NATIVE_COMPILATION AS BEGIN ATOMIC END', [['@l', 's.ids READONLY'], ['@cur', 'CURSOR VARYING'], ['@n', 'int NOT NULL', '3']], 'BEGIN ATOMIC END'],
      ['CREATE PROC p @a VARCHAR(9) /* = 1 */ = \'a, AS = b\' -- one, two\n, @q sysname = "x, y", @i VARCHAR(9) = [z] AS SELECT 1', [['@a', 'VARCHAR(9)', '\'a, AS = b\''], ['@q', 'sysname', '"x, y"'], ['@i', 'VARCHAR(9)', '[z]']], 'SELECT 1'],
      ['CREATE PROC p @a VARCHAR(9) = out AS SELECT 1', [['@a', 'VARCHAR(9)', 'out']], 'SELECT 1']
   ])('%s', (sql, parameters, body) => {
      expect(parts(sql)).toEqual({ parameters, body });
   });

   it.each([
      ['CREATE FUNCTION f() RETURNS INT BEGIN RETURN 1 END', [], 'INT', 'BEGIN RETURN 1 END'],
      ['CREATE FUNCTION f(@a INT = 1) RETURNS DECIMAL(9, 2) WITH EXECUTE AS CALLER, RETURNS NULL ON NULL INPUT AS BEGIN RETURN 1 END', [['@a', 'INT', '1']], 'DECIMAL(9, 2)', 'BEGIN RETURN 1 END'],
      ['CREATE FUNCTION f() RETURNS TABLE RETURN (SELECT 1 AS a)', [], 'TABLE', 'RETURN (SELECT 1 AS a)'],
      ['CREATE FUNCTION f() RETURNS @t TABLE (a INT) AS BEGIN RETURN END', [], '@t TABLE (a INT)', 'BEGIN RETURN END']
   ])('%s', (sql, parameters, returns, body) => {
      expect(parts(sql)).toEqual({ parameters, returns, body });
   });

   it('is null for another text', () => {
      for (const sql of ['', 'CREATE VIEW v AS SELECT 1 AS a', 'CREATE PROCEDURE', 'CREATE PROCEDURE p @a INT', 'CREATE FUNCTION f(@a INT'])
         expect(moduleHeader(sql), sql).toBeNull();
   });
});

describe('changeModule', () => {
   const TEXT = '-- head\nCREATE   PROC s.p\n   @a INT, -- of a\n   @b INT, -- of b\n   @c INT -- of c\nWITH RECOMPILE\nAS\nSELECT 1';
   const change = (parameters: { index: number; sql?: string }[], text = TEXT, returns?: string) =>
      changeModule(text, moduleHeader(text), { orAlter: true, name: '[s].[q]', parameters, sql: 'SELECT 2', returns });
   const all = [{ index: 0 }, { index: 1 }, { index: 2 }];
   const at = (...lines: string[]) => `-- head\nCREATE OR ALTER PROC [s].[q]\n${lines.join('\n')}\nWITH RECOMPILE\nAS\nSELECT 2`;

   it.each([
      ['nothing', all, at('   @a INT, -- of a', '   @b INT, -- of b', '   @c INT -- of c')],
      ['one', [all[0], { index: 1, sql: '@x INT' }, all[2]], at('   @a INT, -- of a', '   @x INT, -- of b', '   @c INT -- of c')],
      ['the first removed', [all[1], all[2]], at('    -- of a', '   @b INT, -- of b', '   @c INT -- of c')],
      ['one removed', [all[0], all[2]], at('   @a INT -- of a', '   , -- of b', '   @c INT -- of c')],
      ['the last removed', [all[0], all[1]], at('   @a INT, -- of a', '   @b INT -- of b', '    -- of c')],
      ['one added', [...all, { index: -1, sql: '@d INT' }], at('   @a INT, -- of a', '   @b INT, -- of b', '   @c INT,', '   @d INT -- of c')],
      ['one added before', [{ index: -1, sql: '@d INT' }, ...all], at('   @d INT,', '   @a INT, -- of a', '   @b INT, -- of b', '   @c INT -- of c')],
      ['the last in place of another', [all[0], all[1], { index: -1, sql: '@d INT' }], at('   @a INT, -- of a', '   @b INT,', '   @d INT -- of b', '    -- of c')],
      ['all removed', [], at('    -- of c')]
   ])('parameters: %s', (_, parameters, expected) => {
      expect(change(parameters)).toBe(expected);
   });

   it('adds the first parameter', () => {
      expect(change([{ index: -1, sql: '@a INT' }, { index: -1, sql: '@b INT' }], 'CREATE PROC p AS SELECT 1')).toBe('CREATE OR ALTER PROC [s].[q]\n   @a INT,\n   @b INT\n AS SELECT 2');
      expect(change([{ index: -1, sql: '@a INT' }], 'CREATE FUNCTION f() RETURNS INT AS SELECT 1', 'BIGINT')).toBe('CREATE OR ALTER FUNCTION [s].[q](@a INT) RETURNS BIGINT AS SELECT 2');
   });

   it('keeps words apart, and the comments in the header', () => {
      expect(change([], 'CREATE /* x */ PROC p AS[sp_who]')).toBe('CREATE OR ALTER /* x */\nPROC [s].[q] AS\nSELECT 2');
   });
});

describe('changeView', () => {
   const body = (sql: string) => viewBody(sql, viewHeader(sql));
   const change = (text: string, sql: string) => changeView(text, viewHeader(text), { orAlter: true, name: '[s].[w]', sql });

   it.each([
      ['CREATE VIEW v AS WITH x AS (SELECT 1 AS a) SELECT a FROM x', 'WITH x AS (SELECT 1 AS a) SELECT a FROM x'],
      ['-- VIEW AS\nCREATE VIEW [v AS x] WITH SCHEMABINDING AS (SELECT 1 AS a)', '(SELECT 1 AS a)'],
      ['CREATE VIEW v(a) WITH SCHEMABINDING AS SELECT 1', '(a) WITH SCHEMABINDING AS SELECT 1']
   ])('the same query leaves the text as it is: %s', (text, sql) => {
      expect(body(text)).toBe(sql);
      expect(change(text, sql).replace(/\n\(a\)/, '(a)')).toBe(text.replace('CREATE VIEW', 'CREATE OR ALTER VIEW').replace(/\[v AS x\]|\bv\b/, '[s].[w]'));
   });

   it('writes the AS when the columns are taken away', () => {
      const text = 'CREATE VIEW v (a) AS SELECT 1';
      for (const sql of ['SELECT 1 AS a', '(SELECT 1 AS a)', 'WITH x AS (SELECT 1 AS a) SELECT a FROM x', '(SELECT 1 AS a) UNION SELECT 2 AS b'])
         expect(change(text, sql)).toBe(`CREATE OR ALTER VIEW [s].[w]\nAS\n${sql}`);
      expect(change(text, 'WITH SCHEMABINDING AS SELECT 1 AS a')).toBe('CREATE OR ALTER VIEW [s].[w]\nWITH SCHEMABINDING AS SELECT 1 AS a');
   });
});

describe('changeTrigger', () => {
   it.each([
      ['CREATE TRIGGER tr ON t FOR INSERT AS SELECT 1', 'CREATE TRIGGER [s].[x] ON [s].[t] INSTEAD OF DELETE AS SELECT 2'],
      ['CREATE TRIGGER a.tr ON a.[FOR] WITH EXECUTE AS \'AS\' AFTER INSERT, UPDATE NOT FOR REPLICATION AS SELECT 1', 'CREATE TRIGGER [s].[x] ON [s].[t] WITH EXECUTE AS \'AS\' INSTEAD OF DELETE NOT FOR REPLICATION AS SELECT 2']
   ])('%s', (text, expected) => {
      const changes = { orAlter: false, name: '[s].[x]', table: '[s].[t]', sql: 'SELECT 2' };
      expect(changeTrigger(text, triggerHeader(text), { ...changes, event: 'INSTEAD OF DELETE' })).toBe(expected);
   });

   it('doesn\'t read the triggers of a database', () => {
      expect(triggerHeader('CREATE VIEW v AS SELECT 1 AS a')).toBeNull();
      expect(triggerHeader('CREATE TRIGGER tr')).toBeNull();
   });
});
