/** Saving a procedure or a function changes only what the editor shows: its text has more than the catalog tells */
import { buildFunctionCall, buildProcedureCall, buildProcedureRun, buildRoutineArguments, callParameters } from 'common/libs/routineCalls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_routines';
const PROCEDURE = `/* Written by: somebody
   CREATE PROCEDURE in a comment */
CREATE PROCEDURE ${SCHEMA}.p
   @a INT = 5, -- the first; one
   @b AS NVARCHAR(20) = N'it''s, AS',
   @list ${SCHEMA}.ids READONLY,
   @code ${SCHEMA}.code = abc,
   @f FLOAT(24) = -1.5e0,
   @d DATE = NULL,
   @out INT = 7 OUTPUT
WITH RECOMPILE, EXECUTE AS OWNER
AS
BEGIN
   SELECT @a AS a, @b AS b, @code AS code, @f AS f, @d AS d, @out AS o;
END`;
const SCALAR = `-- kept
CREATE FUNCTION ${SCHEMA}.f (@a INT = 5, @b ${SCHEMA}.code = N'x') RETURNS ${SCHEMA}.code WITH EXECUTE AS OWNER, RETURNS NULL ON NULL INPUT
BEGIN
   RETURN @b + CAST(@a AS NVARCHAR(3));
END`;
const INLINE = `CREATE FUNCTION ${SCHEMA}.it (@a INT = 5) RETURNS TABLE WITH SCHEMABINDING AS RETURN (SELECT @a AS a)`;
const MULTI = `CREATE FUNCTION ${SCHEMA}.mt (@a INT = 5) RETURNS @t TABLE (a INT) WITH EXECUTE AS OWNER AS BEGIN INSERT INTO @t VALUES (@a); RETURN; END`;

for (const engine of getTestEngines().filter(({ name }) => name === 'mssql')) {
   describe.sequential('mssql routines', () => {
      let place: Place;
      const run = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;
      const text = async (name: string) => (await run(`SELECT OBJECT_DEFINITION(OBJECT_ID('${SCHEMA}.${name}')) AS d`))[0].d.replace(/\r\n/g, '\n');
      const procedure = (routine = 'p') => place.client.getRoutineInformations({ schema: SCHEMA, routine });
      const func = (name: string) => place.client.getFunctionInformations({ schema: SCHEMA, func: name });
      /** The tabs give their own ids to the parameters */
      const asInTab = <T extends { parameters: object[] }>(routine: T) => ({ ...routine, parameters: routine.parameters.map((param, i) => ({ ...param, _antares_id: `tab${i}` })) });
      const saveProcedure = async (changes: object = {}, name = 'p') => place.client.alterRoutine({ routine: asInTab({ ...await procedure(name), ...changes, schema: SCHEMA, oldName: name }) });
      const saveFunction = async (name: string, changes: object = {}) => place.client.alterFunction({ func: asInTab({ ...await func(name), ...changes, schema: SCHEMA, oldName: name }) });
      /** Without the differences of a saved text: the quotes of the name, and spaces in place of OR ALTER */
      const same = (sql: string) => sql.replace(/[[\]]/g, '').replace(/\s+/g, ' ');

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
         await run(`CREATE TYPE ${SCHEMA}.ids AS TABLE (id INT)`);
         await run(`CREATE TYPE ${SCHEMA}.code FROM NVARCHAR(7) NOT NULL`);
         for (const sql of [PROCEDURE, SCALAR, INLINE, MULTI]) await run(sql);
      });
      afterAll(() => place?.close());

      it('show the default values, and the whole code', async () => {
         const { parameters, sql } = await procedure();
         expect(parameters.map(({ name, default: value }: { name: string; default?: string }) => [name, value])).toEqual([
            ['a', '5'], ['b', 'N\'it\'\'s, AS\''], ['list', undefined], ['code', 'abc'], ['f', '-1.5e0'], ['d', 'NULL'], ['out', '7']
         ]);
         expect(sql).toMatch(/^BEGIN\n {3}SELECT @a[\s\S]*END$/);
         expect((await func('f')).sql).toMatch(/^BEGIN\n {3}RETURN @b/);
         expect((await func('mt')).sql).toMatch(/^@t TABLE/);
      });

      it('stay as they are written when they are saved', async () => {
         await saveProcedure();
         expect(same(await text('p'))).toBe(same(PROCEDURE));
         for (const [name, sql] of [['f', SCALAR], ['it', INLINE], ['mt', MULTI]]) {
            await saveFunction(name);
            expect(same(await text(name)), name).toBe(same(sql));
         }
         const [{ recompiled, owner }] = await run(`SELECT is_recompiled AS recompiled, execute_as_principal_id AS owner FROM sys.sql_modules WHERE object_id = OBJECT_ID('${SCHEMA}.p')`);
         expect([recompiled, owner]).toEqual([1, -2]);
      });

      it('change only in the code', async () => {
         const { sql } = await procedure();
         await saveProcedure({ sql: sql.replace('@a AS a', '@a + 1 AS a') });
         expect(same(await text('p'))).toBe(same(PROCEDURE.replace('@a AS a', '@a + 1 AS a')));
         await saveProcedure({ sql });
      });

      it('change in a parameter and keep the others, the options and the comments before them', async () => {
         const { parameters } = await procedure();
         const changed = parameters.map((param: { name: string }) => param.name === 'a' ? { ...param, default: '6' } : param);
         await saveProcedure({ parameters: changed });
         const saved = await procedure();
         expect(saved.parameters).toEqual(changed);
         expect(same(await text('p'))).toBe(same(PROCEDURE.replace('@a INT = 5', '@a INT = 6')));
         await saveProcedure({ parameters: changed.map((param: { name: string }) => param.name === 'd' ? { ...param, name: 'day' } : param), sql: 'SELECT 1 AS n' });
         expect(await text('p')).toMatch(/@a INT = 6, -- the first; one[\s\S]*@f FLOAT\(24\) = -1.5e0,\n {3}@day DATE = NULL,\n/);
         await saveProcedure({ parameters: changed, sql: saved.sql });
         expect(await text('p')).toMatch(/^\/\* Written by[\s\S]*@list it_routines\.ids READONLY[\s\S]*@out INT = 7 OUTPUT\s+WITH RECOMPILE, EXECUTE AS OWNER\nAS/);
         await saveProcedure({ parameters: [], sql: 'SELECT 1 AS n' });
         expect((await procedure()).parameters).toEqual([]);
         await saveProcedure({ parameters: changed, sql: saved.sql });
         expect((await procedure()).parameters).toEqual(changed);

         await saveFunction('f', { parameters: (await func('f')).parameters.slice(0, 1), sql: 'BEGIN RETURN N\'a\' END', returns: 'NVARCHAR', returnsLength: '9' });
         expect(await text('f')).toMatch(/\(@a INT = 5 \) RETURNS NVARCHAR\(9\) WITH EXECUTE AS OWNER, RETURNS NULL ON NULL INPUT\s+BEGIN RETURN/);
      });

      it('change name', async () => {
         await saveProcedure({ name: 'new name' });
         expect(await text('p').catch((): null => null)).toBeNull();
         const [{ d }] = await run(`SELECT OBJECT_DEFINITION(OBJECT_ID('${SCHEMA}.[new name]')) AS d`);
         expect(d).toContain('WITH RECOMPILE, EXECUTE AS OWNER');
      });

      it('run with output parameters', async () => {
         await run(`CREATE PROCEDURE ${SCHEMA}.outputs @a INT = 5, @b NVARCHAR(9) OUTPUT, @c ${SCHEMA}.code = abc OUTPUT, @d DECIMAL(5, 2) OUTPUT AS BEGIN SET @b += N'x'; SET @d = @a; END`);
         const parameters = callParameters('mssql', (await procedure('outputs')).parameters, true);
         const call = (values: (string | undefined)[]) => run(buildProcedureRun('mssql', 'outputs', parameters, values, SCHEMA));
         expect(await call(['1', 'it\'s', 'z', ''])).toEqual([{ b: 'it\'sx', c: 'z', d: '1.00' }]);
         expect(await call([])).toEqual([{ b: null, c: 'abc', d: '5.00' }]);
      });

      it('run with their default values', async () => {
         await run(`CREATE PROCEDURE ${SCHEMA}.defaults @a INT = 5, @b NVARCHAR(9) = N'x', @c INT = NULL AS SELECT @a AS a, @b AS b, @c AS c`);
         const { parameters } = await procedure('defaults');
         const call = (values: (string | undefined)[]) => run(buildProcedureCall('mssql', 'defaults', buildRoutineArguments('mssql', parameters, values), SCHEMA));
         expect(await call([undefined, undefined, undefined])).toEqual([{ a: 5, b: 'x', c: null }]);
         expect(await call([undefined, 'y', ''])).toEqual([{ a: 5, b: 'y', c: null }]);
         const args = buildRoutineArguments('mssql', (await func('it')).parameters, [undefined]);
         expect(await run(buildFunctionCall('mssql', 'it', args, SCHEMA, true))).toEqual([{ a: 5 }]);
      });
   });
}
