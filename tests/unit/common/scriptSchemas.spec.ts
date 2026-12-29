import { ClientCode } from 'common/interfaces/antares';
import { analyzeScriptSchemas, createdObject, guardStatement, schemaUseOf } from 'common/libs/scriptSchemas';
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, '../../fixtures/import', name), 'utf8');
const analyze = (sql: string, client: ClientCode, options = {}) => {
   const { schemas, choice } = analyzeScriptSchemas(sql, client, options);
   return `${choice}: ${schemas.join(', ')}`;
};

describe('security policies of SQL Server', () => {
   const sql = 'CREATE SECURITY POLICY [shop].[rules]\n   ADD FILTER PREDICATE [sec].[f]([id]) ON [shop].[t],\n   ADD BLOCK PREDICATE [sec].[f]([id]) ON [shop].[t] BEFORE UPDATE\n   WITH (STATE = ON, SCHEMABINDING = ON)';

   it('are objects of their schema', () => {
      expect(createdObject(sql, 'mssql')).toEqual({ type: 'SECURITY POLICY', name: '[shop].[rules]', plainName: 'rules' });
      expect(guardStatement(sql, 'mssql', { target: 'shop' })).toBe('run');
      expect(guardStatement(sql, 'mssql', { target: 'other' })).toEqual({ schema: 'shop' });
      expect(analyzeScriptSchemas(sql, 'mssql', { defaultSchema: 'dbo' }).schemas).toEqual(['shop']);
   });
});

describe('analyzeScriptSchemas', () => {
   it.each<[ClientCode, string, string[] | undefined]>([
      ['pg', 'CREATE SCHEMA IF NOT EXISTS "pagila"; SELECT pg_catalog.set_config(\'search_path\', \'"pagila"\', false); CREATE TABLE t (id int);', ['pagila']],
      ['mysql', '/*!40000 DROP DATABASE IF EXISTS `a`*/; CREATE DATABASE /*!32312 IF NOT EXISTS*/ `a`; USE `a`;', ['a']],
      ['mssql', 'CREATE SCHEMA sales', ['sales']],
      ['pg', 'DROP SCHEMA a; SET search_path = a; CREATE TABLE t (id int);', undefined],
      ['mysql', 'USE a; CREATE TABLE t (id int);', undefined]
   ])('tells the schemas that the script creates: %s %s', (client, sql, expected) => {
      expect(analyzeScriptSchemas(sql, client).creates).toEqual(expected);
   });

   it.each<[string, ClientCode, string]>([
      ['mysqldump.sql', 'mysql', 'replaceable: it_dump'],
      ['mariadb-dump.sql', 'maria', 'replaceable: it_dump'],
      ['pg_dump.sql', 'pg', 'fixed: it_pg_dump'],
      ['pg_dump_inserts.sql', 'pg', 'fixed: it_pg_dump']
   ])('%s', (file, client, expected) => {
      expect(analyze(fixture(file), client)).toBe(expected);
      // Cut anywhere: never another schema
      const sql = fixture(file);
      for (let size = 1500; size < sql.length; size += 397)
         expect(analyzeScriptSchemas(sql.slice(0, size), client, { isWhole: false }).schemas.filter(s => !expected.endsWith(s))).toEqual([]);
   });

   it.each<[ClientCode, string, string]>([
      // No schema
      ['mysql', 'CREATE TABLE t (id int); INSERT INTO t VALUES (1);', 'any: '],
      ['pg', 'CREATE TABLE "a.b" (id int); SELECT setval(\'"a.b"\', 1);', 'any: '],
      // References and reads are not where it writes
      ['pg', 'CREATE TABLE t (id int REFERENCES other.x (id)); CREATE VIEW v AS SELECT * FROM other.x;', 'any: '],
      ['pg', 'CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;', 'any: '],
      // Not code
      ['mysql', '-- USE a;\n/* USE b; */ INSERT INTO t VALUES (\'\nUSE c;\n\');\nDELIMITER ;;\nCREATE PROCEDURE p() BEGIN INSERT INTO d.t VALUES (1); END ;;\nDELIMITER ;', 'any: '],
      ['pg', 'CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN SET search_path = a; INSERT INTO b.t VALUES (1); END $$;', 'any: '],
      // Changes of schema
      ['mysql', 'CREATE DATABASE IF NOT EXISTS `a``b`; USE `a``b`; CREATE TABLE t (id int);', 'replaceable: a`b'],
      ['mysql', '/*!40000 DROP DATABASE IF EXISTS `a`*/; /*!50003 USE a */; CREATE TABLE t (id int);', 'replaceable: a'],
      ['maria', 'CREATE /*M!100100 OR REPLACE */ TABLE /*M!100100 a. */ t (id int);', 'fixed: a'],
      ['pg', 'SET search_path = Shop, pg_catalog; CREATE TABLE t (id int);', 'replaceable: shop'],
      ['pg', 'SET search_path TO "$user", public; CREATE TABLE t (id int);', 'replaceable: public'],
      ['pg', 'SET SCHEMA \'a\'; CREATE TABLE t (id int);', 'replaceable: a'],
      ['pg', 'SELECT pg_catalog.set_config(\'search_path\', \'"it\'\'s, ""q"""\', false); CREATE TABLE t (id int);', 'replaceable: it\'s, "q"'],
      ['duckdb', 'CREATE SCHEMA IF NOT EXISTS a; USE a; CREATE TABLE t (id int);', 'replaceable: a'],
      ['duckdb', 'SET schema = \'a\'; CREATE TABLE t (id int);', 'replaceable: a'],
      // Qualified names
      ['mysql', 'CREATE TABLE `a`.`t` (id int);', 'fixed: a'],
      ['mysql', 'CREATE DEFINER=`table`@`x` TRIGGER tr BEFORE INSERT ON a.t FOR EACH ROW SET @x = 1;', 'fixed: a'],
      ['pg', 'CREATE UNIQUE INDEX CONCURRENTLY i ON ONLY a.t (id);', 'fixed: a'],
      ['pg', 'COMMENT ON COLUMN a.t.c IS \'x\';', 'fixed: a'],
      ['pg', 'COMMENT ON COLUMN t.c IS \'x\';', 'any: '],
      ['pg', 'SELECT pg_catalog.setval(\'"a"."s"\', 3, true);', 'fixed: a'],
      ['pg', 'GRANT SELECT ON ALL TABLES IN SCHEMA a TO x;', 'fixed: a'],
      ['duckdb', 'INSERT OR REPLACE INTO db.a.t VALUES (1);', 'fixed: a'],
      // More than one
      ['mysql', 'USE a; CREATE TABLE t (id int); USE b; CREATE TABLE t (id int);', 'fixed: a, b'],
      ['pg', 'CREATE TABLE a.t (id int); CREATE TABLE b.t (id int);', 'fixed: a, b'],
      ['pg', 'DROP TABLE IF EXISTS a.t, b.t;', 'fixed: a, b'],
      // Only some names are qualified
      ['pg', 'CREATE TABLE t (id int); INSERT INTO audit.log VALUES (1);', 'partial: audit']
   ])('%s: %s', (client, sql, expected) => {
      expect(analyze(sql, client)).toBe(expected);
   });

   it('dumps of Antares', () => {
      const types = 'SELECT pg_catalog.set_config(\'search_path\', pg_catalog.quote_ident(pg_catalog.current_schema()) || \', public\', false);\nCREATE TABLE "t" ("id" int);\nSELECT pg_catalog.set_config(\'search_path\', pg_catalog.quote_ident(pg_catalog.current_schema()), false);\n';
      expect(analyze(types, 'pg')).toBe('any: ');
      expect(analyze(`CREATE SCHEMA IF NOT EXISTS "shop";\nSELECT pg_catalog.set_config('search_path', '"shop"', false);\n${types}`, 'pg')).toBe('replaceable: shop');
      // 1.0.0
      expect(analyze('SELECT pg_catalog.set_config(\'search_path\', \'"shop"\', false);\nCREATE SCHEMA IF NOT EXISTS "shop";\nDROP TABLE IF EXISTS "shop"."t";\nCREATE TABLE "shop"."t" ("id" int);', 'pg')).toBe('fixed: shop');
   });

   it('the rows of COPY are not SQL', () => {
      const rows = 'it\'s "\nUSE x;\nCREATE TABLE b.t (id int);\n';
      expect(analyze(`COPY a.t (id) FROM stdin;\n${rows}\\.\nCREATE TABLE a.u (id int);`, 'pg')).toBe('fixed: a');
      expect(analyze(`CREATE TABLE t (id int);\nCOPY t (id) FROM stdin;\n${rows}`, 'pg', { isWhole: false })).toBe('any: ');
   });

   it('reads the names of a statement cut after them', () => {
      expect(analyze(`INSERT INTO a.t VALUES ${'(1),'.repeat(3000)}`, 'mysql', { isWhole: false })).toBe('fixed: a');
      expect(analyze('CREATE TABLE a.t (id int); INSERT INTO b', 'mysql', { isWhole: false })).toBe('fixed: a');
   });

   it('SQL Server: always the schemas of the file, or the default one of the user', () => {
      const options = { defaultSchema: 'dbo' };
      const analyzeAll = (sql: string) => analyzeScriptSchemas(sql, 'mssql', options);
      expect(analyzeAll('CREATE TABLE t (id int)\nINSERT t VALUES (1)\nGO')).toEqual({ schemas: ['dbo'], choice: 'fixed', databases: [] });
      expect(analyzeAll('SELECT 1')).toEqual({ schemas: ['dbo'], choice: 'fixed', databases: [] });
      expect(analyzeAll('USE [shop]\nGO\nCREATE TABLE [sales].[a]]b] (id int, o int REFERENCES [sales].[o] (id) ON DELETE CASCADE ON UPDATE NO ACTION)\nGO\nCREATE VIEW [sales].[v] AS SELECT 1 AS x\nGO\nCREATE PROCEDURE sales.p AS BEGIN DELETE FROM other.t; END'))
         .toEqual({ schemas: ['sales'], choice: 'fixed', databases: ['shop'] });
   });

   it('is quick with many statements', () => {
      const started = Date.now();
      analyzeScriptSchemas('INSERT INTO "t" ("a") VALUES (\'text\');\n'.repeat(25000), 'pg');
      analyzeScriptSchemas('COPY a.t (id) FROM stdin;\n1\n\\.\n'.repeat(20000), 'pg');
      analyzeScriptSchemas('INSERT INTO [a].[t] VALUES (1);\n'.repeat(30000), 'mssql', { defaultSchema: 'dbo' });
      expect(Date.now() - started).toBeLessThan(3000);
   });
});

describe('guardStatement', () => {
   const guard = (sql: string, client: ClientCode = 'pg', options = {}) => guardStatement(sql, client, { target: 'copy', skip: ['shop'], ...options });

   it('reads the statement after nested comments, where they nest', () => {
      for (const client of ['pg', 'duckdb'] as ClientCode[])
         expect(guard('/* a /* b */ c */ CREATE SCHEMA shop', client), client).toBe('skip');
      expect(guard('/* a /* b */ CREATE SCHEMA shop', 'mysql')).toBe('skip');
   });

   it('leaves out the known changes of schema', () => {
      for (const sql of ['CREATE SCHEMA shop', 'DROP SCHEMA IF EXISTS shop CASCADE', 'ALTER SCHEMA shop OWNER TO x', 'COMMENT ON SCHEMA shop IS \'x\'', 'SET search_path = shop', 'RESET search_path', 'SET search_path TO DEFAULT', 'SELECT set_config(\'search_path\', \'\', false)'])
         expect(guard(sql), sql).toBe('skip');
      for (const sql of ['/*!40000 DROP DATABASE IF EXISTS `shop`*/;', 'USE shop;', 'ALTER DATABASE `shop` CHARACTER SET latin1 COLLATE latin1_swedish_ci'])
         expect(guard(sql, 'mysql'), sql).toBe('skip');
   });

   it('stops on the unexpected ones, and on names of other schemas', () => {
      expect(guard('SET search_path = other')).toEqual({ schema: 'other' });
      expect(guard('USE other', 'mysql')).toEqual({ schema: 'other' });
      expect(guard('DROP TABLE shop.t')).toEqual({ schema: 'shop' });
      expect(guard('INSERT INTO audit.log VALUES (1)', 'pg', { write: ['audit'] })).toBe('run');
   });

   it('runs the rest', () => {
      for (const sql of ['CREATE TABLE t (id int)', 'DROP TABLE copy.t', 'SET search_path = copy', 'SELECT 1', 'SET client_encoding = \'UTF8\''])
         expect(guard(sql), sql).toBe('run');
      expect(guard('USE COPY', 'duckdb')).toBe('run');
      expect(guard('USE COPY', 'mysql')).toEqual({ schema: 'COPY' });
   });

   it('finds the statement after a long comment', () => {
      for (const comment of [`-- ${'x'.repeat(9000)}\n`, `/*Made ${'y\n'.repeat(9000)}*/`, `# ${'x'.repeat(9000)}\n\n--\n`])
         expect(guard(`${comment}USE other`, 'mysql')).toEqual({ schema: 'other' });
      expect(schemaUseOf(`-- ${'x'.repeat(3000)}\n/* ${'y'.repeat(900)} */\nUSE a`, 'mysql')).toEqual({ type: 'switch', schemas: ['a'] });
   });
});
