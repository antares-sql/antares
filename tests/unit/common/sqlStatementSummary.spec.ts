import { describe, expect, it } from 'vitest';

import { changesData, onlyReads, summarizeStatements, summaryCounts } from '../../../src/common/libs/sqlStatementSummary';

const one = (sql: string, client: 'pg' | 'mysql' | 'maria' | 'mssql' | 'sqlite' = 'pg') => summarizeStatements(sql, client)[0];

describe('SQL statement summary', () => {
   it('select is safe', () => {
      expect(one('SELECT * FROM users WHERE id = 1')).toMatchObject({ kind: 'select', destructive: false });
   });

   it('drop table is destructive with its name', () => {
      expect(one('DROP TABLE IF EXISTS "shop"."users";')).toMatchObject({ kind: 'drop', destructive: true, object: 'shop.users', objectType: 'table' });
      expect(one('DROP TABLE `shop`.`users`', 'mysql')).toMatchObject({ object: 'shop.users' });
      expect(one('DROP TABLE [dbo].[users]', 'mssql')).toMatchObject({ object: 'dbo.users' });
   });

   it('drop database and schema', () => {
      expect(one('DROP DATABASE shop')).toMatchObject({ destructive: true, object: 'shop', objectType: 'database' });
      expect(one('DROP SCHEMA analytics CASCADE')).toMatchObject({ destructive: true, object: 'analytics', objectType: 'schema' });
   });

   it('drop after a comment is found', () => {
      const infos = summarizeStatements('/* cleanup */ DROP TABLE t; -- done\nSELECT 1;', 'pg');
      expect(infos.map(i => i.kind)).toEqual(['drop', 'select']);
      expect(infos[0]).toMatchObject({ destructive: true, object: 't' });
   });

   it('update without where', () => {
      expect(one('UPDATE users SET active = false')).toMatchObject({ kind: 'update', noWhere: true, destructive: true, object: 'users' });
   });

   it('where inside a string does not count', () => {
      expect(one('UPDATE t SET note = \'where\'')).toMatchObject({ noWhere: true, destructive: true });
   });

   it('where inside a comment does not count', () => {
      expect(one('DELETE FROM t -- WHERE id = 1')).toMatchObject({ kind: 'delete', noWhere: true, destructive: true, object: 't' });
   });

   it('where inside a subquery does not count', () => {
      expect(one('UPDATE t SET a = (SELECT b FROM c WHERE c.id = 1)')).toMatchObject({ noWhere: true, destructive: true });
   });

   it('delete with where is not destructive', () => {
      expect(one('DELETE FROM t WHERE id = 1')).toMatchObject({ kind: 'delete', noWhere: false, destructive: false });
   });

   it('cte update with where', () => {
      expect(one('WITH x AS (SELECT id FROM a) UPDATE t SET v = 1 WHERE id IN (SELECT id FROM x)'))
         .toMatchObject({ kind: 'update', noWhere: false, destructive: false, object: 't' });
   });

   it('truncate', () => {
      expect(one('TRUNCATE TABLE logs')).toMatchObject({ kind: 'truncate', destructive: true, object: 'logs' });
      expect(one('TRUNCATE logs')).toMatchObject({ object: 'logs' });
   });

   it('alter table drop column is destructive', () => {
      expect(one('ALTER TABLE users DROP COLUMN email')).toMatchObject({ kind: 'alter', destructive: true, object: 'users' });
      expect(one('ALTER TABLE users ADD COLUMN email text')).toMatchObject({ kind: 'alter', destructive: false });
   });

   it('insert and create are not destructive', () => {
      expect(one('INSERT INTO t VALUES (1)')).toMatchObject({ kind: 'insert', destructive: false });
      expect(one('CREATE TABLE t (id int)')).toMatchObject({ kind: 'create', destructive: false });
   });

   it('multi statement script counts each', () => {
      expect(summarizeStatements('SELECT 1; UPDATE a SET x = 1; UPDATE b SET y = 2 WHERE id = 3;', 'pg').map(i => i.kind))
         .toEqual(['select', 'update', 'update']);
   });

   it('mssql batch without semicolons still finds the drop', () => {
      const infos = summarizeStatements('SELECT 1\nDROP TABLE t\nGO\nSELECT 2', 'mssql');
      expect(infos.some(i => i.destructive && i.object === 't')).toBe(true);
   });

   it('plain explain is a read', () => {
      expect(one('EXPLAIN DELETE FROM users')).toMatchObject({ kind: 'select', destructive: false });
      expect(one('EXPLAIN (FORMAT JSON) DELETE FROM users')).toMatchObject({ kind: 'select', destructive: false });
      expect(one('EXPLAIN (ANALYZE false) DELETE FROM users')).toMatchObject({ kind: 'select', destructive: false });
      expect(one('EXPLAIN QUERY PLAN DELETE FROM users', 'sqlite')).toMatchObject({ kind: 'select', destructive: false });
      expect(one('EXPLAIN FORMAT=JSON UPDATE users SET a = 1', 'mysql')).toMatchObject({ kind: 'select', destructive: false });
   });

   it('explain analyze is the statement it runs', () => {
      expect(one('EXPLAIN ANALYZE DELETE FROM users')).toMatchObject({ kind: 'delete', destructive: true, noWhere: true, object: 'users' });
      expect(one('explain analyze verbose update users set a = 1')).toMatchObject({ kind: 'update', destructive: true, noWhere: true, object: 'users' });
      expect(one('EXPLAIN (ANALYZE, FORMAT JSON) DELETE FROM users')).toMatchObject({ kind: 'delete', destructive: true, object: 'users' });
      expect(one('EXPLAIN (ANALYZE true, BUFFERS) DELETE FROM users WHERE id = 1')).toMatchObject({ kind: 'delete', destructive: false, noWhere: false });
      expect(one('EXPLAIN ANALYZE FORMAT=TREE DELETE FROM users', 'mysql')).toMatchObject({ kind: 'delete', destructive: true });
      expect(one('ANALYZE FORMAT=JSON DELETE FROM users', 'maria')).toMatchObject({ kind: 'delete', destructive: true, object: 'users' });
      expect(one('EXPLAIN ANALYZE WITH x AS (SELECT 1) UPDATE t SET a = 1')).toMatchObject({ kind: 'update', destructive: true, object: 't' });
      expect(one('EXPLAIN ANALYZE SELECT * FROM users')).toMatchObject({ kind: 'select', destructive: false });
   });

   it('keeps the whole statement as sql', () => {
      expect(one('EXPLAIN ANALYZE DELETE FROM users').sql).toBe('EXPLAIN ANALYZE DELETE FROM users');
   });

   it('analyze of statistics is not a statement run', () => {
      expect(one('ANALYZE users')).toMatchObject({ kind: 'other', destructive: false });
      expect(one('ANALYZE TABLE users', 'mysql')).toMatchObject({ kind: 'other', destructive: false });
   });

   it('summaryCounts groups kinds', () => {
      const infos = summarizeStatements('DROP TABLE a; UPDATE b SET x = 1; UPDATE c SET y = 1; SELECT 1;', 'pg');
      expect(summaryCounts(infos)).toEqual({ DROP: 1, 'UPDATE without WHERE': 2, SELECT: 1 });
   });
});

describe('changesData', () => {
   it.each([
      'DELETE FROM t RETURNING *',
      'insert into t values (1) returning *',
      'INSERT OR REPLACE INTO t VALUES (1) RETURNING *',
      'WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d',
      'WITH d AS MATERIALIZED (\n  UPDATE t SET a = 1 RETURNING *) SELECT * FROM d',
      'WITH d AS (/* x */ DELETE FROM t RETURNING *) SELECT * FROM d',
      'WITH d AS (UPDATE "my t" SET a = 1 RETURNING *) SELECT * FROM d',
      'WITH x AS (SELECT 1) DELETE FROM t RETURNING *',
      'EXPLAIN ANALYZE DELETE FROM t',
      'EXPLAIN ANALYZE VERBOSE UPDATE t SET a = 1',
      'EXPLAIN (ANALYZE) DELETE FROM t',
      'EXPLAIN ANALYZE FORMAT=TREE INSERT INTO t VALUES (1)',
      'ANALYZE FORMAT=JSON DELETE FROM t'
   ])('%s', sql => expect(changesData(sql, 'duckdb')).toBe(true));

   it.each([
      'SELECT \'(DELETE FROM t\' AS s',
      'SELECT replace(a, \'x\', \'y\'), "(delete from" FROM t',
      'SELECT * FROM t -- (DELETE FROM t)',
      'SELECT (updated) FROM t',
      'FROM t',
      'EXPLAIN DELETE FROM t',
      'EXPLAIN ANALYZE SELECT * FROM t'
   ])('not: %s', sql => expect(changesData(sql, 'duckdb')).toBe(false));
});

describe('onlyReads', () => {
   it.each([
      'SELECT * FROM t',
      '-- INSERT INTO t\nSELECT \'DROP\', "delete", last_update FROM t;',
      'USE a; SELECT * FROM t; SHOW TABLES;',
      'WITH x AS (SELECT 1) SELECT * FROM x',
      '(SELECT 1) UNION (SELECT 2)',
      'FROM t'
   ])('%s', sql => expect(onlyReads(sql, 'duckdb')).toBe(true));

   it.each([
      '',
      'INSERT INTO t VALUES (1); SELECT * FROM t',
      'CREATE TEMP TABLE x (a INT); SELECT * FROM t',
      'SELECT * FROM t; CALL p()',
      'UPDATE t SET a = 1 RETURNING *',
      'WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d',
      'SELECT * INTO u FROM t',
      'EXPLAIN ANALYZE DELETE FROM t',
      'DO $$ BEGIN END $$'
   ])('not: %s', sql => expect(onlyReads(sql, 'pg')).toBe(false));

   it('looks inside a batch without terminators', () => {
      expect(onlyReads('SELECT * FROM t\nINSERT INTO t VALUES (1)', 'mssql')).toBe(false);
      expect(onlyReads('SELECT * FROM t\nEXEC p', 'mssql')).toBe(false);
      expect(onlyReads('SELECT * FROM t\nGO\nSELECT * FROM u', 'mssql')).toBe(true);
   });
});
