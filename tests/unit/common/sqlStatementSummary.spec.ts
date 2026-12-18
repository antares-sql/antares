import { describe, expect, it } from 'vitest';

import { changesData, summarizeStatements, summaryCounts } from '../../../src/common/libs/sqlStatementSummary';

const one = (sql: string, client: 'pg' | 'mysql' | 'mssql' | 'sqlite' = 'pg') => summarizeStatements(sql, client)[0];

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
      'WITH x AS (SELECT 1) DELETE FROM t RETURNING *'
   ])('%s', sql => expect(changesData(sql, 'duckdb')).toBe(true));

   it.each([
      'SELECT \'(DELETE FROM t\' AS s',
      'SELECT replace(a, \'x\', \'y\'), "(delete from" FROM t',
      'SELECT * FROM t -- (DELETE FROM t)',
      'SELECT (updated) FROM t',
      'FROM t'
   ])('not: %s', sql => expect(changesData(sql, 'duckdb')).toBe(false));
});
