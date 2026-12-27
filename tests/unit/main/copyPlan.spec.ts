import { describe, expect, it } from 'vitest';

import { conflictKey } from '../../../src/common/interfaces/copy';
import { needsCompatibility } from '../../../src/common/libs/copyCompatibility';
import { createdObject, statementObject } from '../../../src/common/libs/scriptSchemas';
import { planCopy, reusedObjects } from '../../../src/main/libs/copy/copyPlan';

type Structure = Parameters<typeof planCopy>[0];
const named = (...names: string[]) => names.map(name => ({ name })) as never;
const structure = (tables: string[], views: string[] = [], more: Record<string, unknown> = {}): Structure => ({
   tables: [...tables.map(name => ({ name, type: 'table' })), ...views.map(name => ({ name, type: 'view' }))] as never,
   ...more
});
const all = (...tables: string[]) => tables.map(table => ({ table, includeStructure: true, includeContent: true }));
const includes = { views: true, functions: true, triggers: true, routines: true, schedulers: true };
const keys = (plan: ReturnType<typeof planCopy>) => plan.conflicts.map(conflictKey);

describe('what a copy finds in the destination', () => {
   it('only what is copied, of the same kind', () => {
      const source = structure(['a', 'b'], ['v'], { functions: named('f'), procedures: named('p') });
      const target = structure(['a', 'b', 'mine'], ['v', 'other'], { functions: named('p'), procedures: named('p') });
      expect(keys(planCopy(source, target, { tables: all('a'), includes }, 'mysql'))).toEqual(['table a', 'view v', 'procedure p']);
      expect(keys(planCopy(source, target, { tables: all('a'), includes: {} }, 'mysql'))).toEqual(['table a']);
   });

   it('another case is another object only where names are exact', () => {
      const source = structure(['Users'], ['V']);
      const target = structure(['users'], ['v']);
      expect(keys(planCopy(source, target, { tables: all('Users'), includes }, 'mysql'))).toEqual(['table users', 'view v']);
      expect(keys(planCopy(source, target, { tables: all('Users'), includes }, 'pg'))).toEqual([]);
   });

   it('a view with the name of a table, and the opposite, stop the copy', () => {
      expect(() => planCopy(structure(['x']), structure([], ['x']), { tables: all('x'), includes }, 'pg')).toThrow('is a view in the destination');
      expect(() => planCopy(structure([], ['x']), structure(['x']), { tables: [], includes }, 'pg')).toThrow('is a table in the destination');
      expect(keys(planCopy(structure([], ['x']), structure(['x']), { tables: [], includes: {} }, 'pg'))).toEqual([]);
   });

   it('the triggers of a replaced table go away with it, the ones of tables left out are not copied', () => {
      const trigger = (name: string, table: string) => ({ name, table });
      const source = structure(['a', 'b'], [], { triggers: [trigger('ta', 'a'), trigger('tb', 'b')] });
      expect(keys(planCopy(source, structure(['a'], [], { triggers: [trigger('ta', 'a')] }), { tables: all('a'), includes }, 'mysql'))).toEqual(['table a']);
      expect(keys(planCopy(source, structure(['z'], [], { triggers: [trigger('ta', 'z'), trigger('tb', 'z')] }), { tables: all('a'), includes }, 'mysql'))).toEqual(['trigger ta']);
   });

   it('tells the tables left out, and the ones that nothing can refer to', () => {
      const { excludedTables, missingTables } = planCopy(structure(['a', 'b', 'c']), structure(['b']), { tables: all('a'), includes }, 'pg');
      expect(excludedTables).toEqual(['b', 'c']);
      expect(missingTables).toEqual(['c']);
   });

   it('types and sequences are reused only when they are the same', () => {
      expect(reusedObjects({ 'type mood': 'a,b', 'sequence s': '' }, { 'type mood': 'a,b', 'type other': '' })).toEqual(['type mood']);
      expect(() => reusedObjects({ 'type mood': 'a,b' }, { 'type mood': 'a' })).toThrow('The type "mood" of the destination is different');
   });
});

describe('compatible copy', () => {
   const mysql = (number: string) => ({ client: 'mysql' as const, version: { number, flavor: 'mysql' } });
   const maria = (number: string) => ({ client: 'maria' as const, version: { number, flavor: 'maria' } });

   it('to the other server or to an older version', () => {
      expect(needsCompatibility(mysql('8.0.36'), maria('11.4.2'))).toBe(true);
      expect(needsCompatibility(maria('10.6.1'), mysql('8.4.0'))).toBe(true);
      expect(needsCompatibility(mysql('8.4.0'), mysql('5.7.44'))).toBe(true);
      // A MySQL connection to a MariaDB server
      expect(needsCompatibility({ client: 'mysql', version: { number: '11.4.2', flavor: 'maria' } }, maria('11.4.2'))).toBe(false);
   });

   it('not to the same version or a newer one, nor where a dump has no such option', () => {
      expect(needsCompatibility(mysql('8.0.36'), mysql('8.4.0'))).toBe(false);
      expect(needsCompatibility({ client: 'pg', version: { number: '17.1' } }, { client: 'pg', version: { number: '11.2' } })).toBe(false);
      expect(needsCompatibility({ client: 'mysql' }, { client: 'mysql' })).toBe(false);
   });
});

describe('objects created by a script', () => {
   it.each([
      ['CREATE TABLE `a``b` (id INT)', 'mysql', { type: 'TABLE', name: '`a``b`', plainName: 'a`b' }],
      ['/* x */ CREATE DEFINER=`root`@`%` PROCEDURE `p` () SELECT 1', 'mysql', { type: 'PROCEDURE', name: '`p`', plainName: 'p' }],
      ['CREATE OR REPLACE FUNCTION "f"(a int) RETURNS int', 'pg', { type: 'FUNCTION', name: '"f"', plainName: 'f' }],
      ['CREATE PROC [s].[my proc] AS SELECT 1', 'mssql', { type: 'PROCEDURE', name: '[s].[my proc]', plainName: 'my proc' }],
      ['CREATE OR REPLACE MACRO "m"(a) AS TABLE SELECT a', 'duckdb', { type: 'MACRO', name: '"m"', plainName: 'm', isTable: true }],
      ['CREATE UNIQUE INDEX i ON t (a)', 'pg', null],
      ['INSERT INTO t VALUES (\'CREATE TABLE x\')', 'pg', null]
   ] as const)('%s', (sql, client, object) => {
      expect(createdObject(sql, client)).toEqual(object);
   });

   it('names the object of a failed statement, never its values', () => {
      expect(statementObject('INSERT INTO "users" ("a") VALUES (\'secret\')', 'pg')).toBe('"users"');
      expect(statementObject('ALTER TABLE ONLY "users" ADD CHECK (a > 1)', 'pg')).toBe('"users"');
      expect(statementObject('SET x = 1', 'mysql')).toBeNull();
   });
});
