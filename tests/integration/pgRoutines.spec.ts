/** Saving a function or a procedure changes only what was edited: its definition has more than the editor shows */
import { buildFunctionCall, buildProcedureCall, buildRoutineArguments, callParameters } from 'common/libs/routineCalls';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_Routines';
const S = `"${SCHEMA}"`;
const ROLE = 'it_routines_role';
const SETUP = [
   `CREATE DOMAIN ${S}."Code" AS text`,
   `CREATE FUNCTION ${S}.clauses("A" integer, VARIADIC rest integer[]) RETURNS SETOF text LANGUAGE sql IMMUTABLE STRICT LEAKPROOF PARALLEL SAFE COST 7 ROWS 5 SECURITY DEFINER
      SET work_mem = '8MB' AS $$ SELECT ("A" + cardinality(rest))::text $$`,
   `CREATE FUNCTION ${S}.tab(integer, b text DEFAULT 'x, y') RETURNS TABLE(x integer, y text) LANGUAGE sql STABLE AS 'SELECT $1, b'`,
   `CREATE FUNCTION ${S}.types(a ${S}."Code", b timestamp(3), c integer[], d ${S}."Code"[], e "char") RETURNS ${S}."Code" LANGUAGE sql AS 'SELECT a'`,
   `CREATE FUNCTION ${S}.outs(a integer, OUT b integer, INOUT c text) LANGUAGE plpgsql AS $body$ BEGIN b := a; c := 'AS $function$ LANGUAGE sql SECURITY DEFINER'; END $body$`,
   `CREATE FUNCTION ${S}.over(a integer) RETURNS integer LANGUAGE sql AS 'SELECT 1'`,
   `CREATE FUNCTION ${S}.over(z text, y text) RETURNS text LANGUAGE sql AS $$ SELECT '2' $$`,
   `CREATE PROCEDURE ${S}.over(k boolean) LANGUAGE sql AS 'SELECT 3'`,
   `CREATE PROCEDURE ${S}.proc(a integer, INOUT b text DEFAULT 'x') LANGUAGE plpgsql SET work_mem = '8MB' AS $$ BEGIN b := b || a; END $$`,
   `CREATE FUNCTION ${S}.trg() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET work_mem = '8MB' AS $$ BEGIN RETURN NEW; END $$`,
   `CREATE FUNCTION ${S}.used(a integer) RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT a'`,
   `CREATE VIEW ${S}.v AS SELECT ${S}.used(1) AS n`
];

for (const engine of getTestEngines().filter(({ name }) => name === 'pg')) {
   describe.sequential('pg routines', () => {
      let place: Place;
      const rows = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;
      /** Everything the server knows of the routines with a name */
      const stored = (name: string) => rows(`SELECT pg_get_functiondef(p.oid) AS definition, obj_description(p.oid, 'pg_proc') AS comment, p.proacl::text AS acl, p.proowner::regrole::text AS owner
         FROM pg_proc p WHERE p.pronamespace = '${S}'::regnamespace AND p.proname = '${name}' ORDER BY p.prokind, p.oid`);
      const definition = async (name: string) => (await stored(name))[0].definition as string;
      const read = (name: string, isProcedure = false) => isProcedure
         ? place.client.getRoutineInformations({ schema: SCHEMA, routine: name })
         : place.client.getFunctionInformations({ schema: SCHEMA, func: name });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const save = async (name: string, change: (infos: any) => object = () => ({}), isProcedure = false) => {
         const infos = await read(name, isProcedure);
         // The tabs give their own ids to the parameters
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const edited = { ...infos, parameters: infos.parameters.map((param: any, i: number) => ({ ...param, _antares_id: `tab${i}` })) };
         const saved = { ...edited, ...change(edited), schema: SCHEMA, oldName: name };
         if (isProcedure) await place.client.alterRoutine({ routine: saved });
         else await place.client.alterFunction({ func: saved });
      };

      const open = async () => {
         place ??= await openPlace(engine, SCHEMA);
         await place.reset();
         await rows(`DROP ROLE IF EXISTS ${ROLE}`);
         await rows(`CREATE ROLE ${ROLE}`);
         for (const sql of SETUP) await rows(sql);
         for (const [kind, signature] of [['FUNCTION', 'clauses(integer, integer[])'], ['PROCEDURE', 'proc(integer, text)']]) {
            await rows(`COMMENT ON ${kind} ${S}.${signature} IS 'It''s a note'`);
            await rows(`REVOKE ALL ON ${kind} ${S}.${signature} FROM PUBLIC`);
            await rows(`GRANT EXECUTE ON ${kind} ${S}.${signature} TO ${ROLE} WITH GRANT OPTION`);
         }
      };
      beforeEach(open);
      afterAll(async () => {
         await place.reset();
         await rows(`DROP ROLE IF EXISTS ${ROLE}`);
         await place.close();
      });

      it('show the parameters and the type as they are', async () => {
         const described = async (name: string, isProcedure = false) => {
            const { parameters, returns } = await read(name, isProcedure);
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            return [returns, ...parameters.map(({ context, name, type, default: value }: any) => [context, name, type, ...(value ? [value] : [])].join(' '))];
         };
         expect(await described('clauses')).toEqual(['SETOF TEXT', 'IN A INTEGER', 'VARIADIC rest INTEGER[]']);
         expect(await described('tab')).toEqual(['TABLE(x integer, y text)', 'IN  INTEGER', 'IN b TEXT \'x, y\'::text']);
         expect(await described('types')).toEqual(['"Code"', 'IN a "Code"', 'IN b TIMESTAMP WITHOUT TIME ZONE', 'IN c INTEGER[]', 'IN d "Code"[]', 'IN e "char"']);
         expect(await described('outs')).toEqual(['RECORD', 'IN a INTEGER', 'OUT b INTEGER', 'INOUT c TEXT']);
         expect(await described('proc', true)).toEqual([undefined, 'IN a INTEGER', 'INOUT b TEXT \'x\'::text']);
         // Of one of the functions with the name, and not of the others or of the procedure
         expect(await described('over')).toEqual(['INTEGER', 'IN a INTEGER']);
         expect(await described('over', true)).toEqual([undefined, 'IN k BOOLEAN']);
      });

      it.each(['clauses', 'tab', 'types', 'outs', 'over', 'used'])('%s is the same after it\'s saved', async name => {
         const before = await stored(name);
         await save(name);
         expect(await stored(name)).toEqual(before);
      });

      it('a procedure is the same after it\'s saved', async () => {
         const before = await stored('proc');
         await save('proc', undefined, true);
         expect(await stored('proc')).toEqual(before);
      });

      it('a change of the code changes only that', async () => {
         const [before] = await stored('clauses');
         await save('clauses', ({ sql }) => ({ sql: sql.replace('"A" +', '"A" -') }));
         expect(await stored('clauses')).toEqual([{ ...before, definition: before.definition.replace('"A" +', '"A" -') }]);
         // A view depends on it: it's never dropped
         await save('used', () => ({ sql: '$$ SELECT a + 1 $$' }));
         expect(await rows(`SELECT n FROM ${S}.v`)).toEqual([{ n: 2 }]);
      });

      it('the security and the language change only themselves', async () => {
         const before = await definition('clauses');
         await save('clauses', () => ({ security: 'INVOKER' }));
         expect(await definition('clauses')).toBe(before.replace(' SECURITY DEFINER', ''));
         await save('clauses', () => ({ security: 'DEFINER' }));
         expect(await definition('clauses')).toBe(before);
         const tab = await definition('tab');
         await save('tab', () => ({ language: 'plpgsql', sql: '$function$ BEGIN RETURN QUERY SELECT $1, b; END $function$' }));
         expect(await definition('tab')).toBe(tab.replace('LANGUAGE sql', 'LANGUAGE plpgsql').replace('$function$SELECT $1, b$', '$function$ BEGIN RETURN QUERY SELECT $1, b; END $'));
      });

      it('a new name keeps all the rest, also in a function used by a view', async () => {
         const [before] = await stored('clauses');
         await save('clauses', () => ({ name: 'New "name"' }));
         expect(await stored('clauses')).toEqual([]);
         expect(await stored('New "name"')).toEqual([{ ...before, definition: before.definition.replace('.clauses(', '."New ""name"""(') }]);
         await save('used', () => ({ name: 'renamed' }));
         expect(await rows(`SELECT n FROM ${S}.v`)).toEqual([{ n: 1 }]);
      });

      it('other parameters keep the options, the comment, the permissions and the owner', async () => {
         const edit = ({ parameters }: { parameters: { name: string }[] }) => ({ parameters: [parameters[0], { context: 'IN', name: 'added', type: 'BIGINT', length: '', _antares_id: 'new' }, ...parameters.slice(1)] });
         await rows(`ALTER FUNCTION ${S}.clauses(integer, integer[]) OWNER TO ${ROLE}`);
         const [before] = await stored('clauses');
         await save('clauses', edit);
         const after = await stored('clauses');
         expect(after).toHaveLength(1);
         expect(after[0]).toMatchObject({ definition: before.definition.replace('integer, VARIADIC', 'integer, added bigint, VARIADIC'), comment: 'It\'s a note', owner: ROLE });
         const [allowed] = await rows(`SELECT has_function_privilege('${ROLE}', p.oid, 'EXECUTE WITH GRANT OPTION') AS role, has_function_privilege('public', p.oid, 'EXECUTE') AS everybody FROM pg_proc p WHERE p.proname = 'clauses' AND p.pronamespace = '${S}'::regnamespace`);
         expect(allowed).toEqual({ role: true, everybody: false });

         const [proc] = await stored('proc');
         await save('proc', edit, true);
         expect(await stored('proc')).toEqual([{ ...proc, definition: proc.definition.replace(/((?:IN )?)a integer, /, (text: string, mode: string) => `${text}${mode}added bigint, `) }]);
      });

      it('a type, a name and a default value change only their parameter', async () => {
         const before = await definition('types');
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const change = (index: number, changes: object) => ({ parameters }: any) => ({ parameters: parameters.map((param: object, i: number) => i === index ? { ...param, ...changes } : param) });
         await save('types', change(1, { type: 'DATE', name: 'other' }));
         expect(await definition('types')).toBe(before.replace('b timestamp without time zone', 'other date'));
         await save('clauses', infos => ({ ...change(1, { name: 'others' })(infos), sql: infos.sql.replace('rest', 'others') }));
         expect(await definition('clauses')).toContain('("A" integer, VARIADIC others integer[])');
         await save('outs', change(0, { type: 'BIGINT' }));
         expect(await definition('outs')).toContain('(a bigint, OUT b integer, INOUT c text)\n RETURNS record\n');
         // Only the default value: the function can stay, and with it the view
         await save('used', change(0, { default: '5' }));
         expect(await definition('used')).toContain('(a integer DEFAULT 5)');
      });

      it('another type of the result', async () => {
         const before = await definition('clauses');
         await save('clauses', () => ({ returns: 'TEXT' }));
         expect(await definition('clauses')).toBe(before.replace('SETOF text', 'text').replace(' ROWS 5', ''));
      });

      it('a change refused by the server leaves the function as it was', async () => {
         const before = await stored('clauses');
         await expect(save('clauses', ({ parameters }) => ({ parameters: parameters.slice(1), sql: '$$ SELECT nothing $$' }))).rejects.toThrow('nothing');
         await expect(save('clauses', ({ sql }) => ({ name: 'tab2', parameters: [], sql }))).rejects.toThrow();
         expect(await stored('clauses')).toEqual(before);
         await expect(save('used', () => ({ parameters: [] }))).rejects.toThrow();
         expect(await rows(`SELECT n FROM ${S}.v`)).toEqual([{ n: 1 }]);
      });

      it('the comment is shown and saved', async () => {
         const [before] = await stored('clauses');
         expect(await read('clauses')).toMatchObject({ comment: 'It\'s a note' });
         await save('clauses', () => ({ comment: 'Another \\ "one"', name: 'commented' }));
         expect(await stored('commented')).toMatchObject([{ comment: 'Another \\ "one"', acl: before.acl }]);
         await save('commented', ({ parameters }) => ({ comment: '', parameters: [parameters[1]], sql: '$$ SELECT 1 $$', returns: 'INTEGER' }));
         expect(await stored('commented')).toMatchObject([{ comment: null }]);
         const created = { schema: SCHEMA, sql: '$$ BEGIN END $$', language: 'plpgsql', security: 'INVOKER', comment: 'It\'s new' };
         const parameters = [{ context: 'IN', name: 'a', type: 'INTEGER[]' }, { context: 'INOUT', name: 'b', type: 'TEXT' }];
         await place.client.createFunction({ ...created, name: 'made', parameters: parameters.slice(0, 1), returns: 'VOID' });
         await place.client.createRoutine({ ...created, name: 'made_p', parameters });
         await place.client.createTriggerFunction({ ...created, name: 'made_t' });
         for (const name of ['made', 'made_p', 'made_t']) expect(await stored(name)).toMatchObject([{ comment: 'It\'s new' }]);
      });

      it('only the one shown changes, among the ones with the same name', async () => {
         const [func, other, procedure] = await stored('over');
         await save('over', () => ({ sql: '$$ SELECT 7 $$' }));
         expect(await stored('over')).toEqual([{ ...func, definition: func.definition.replace('$function$SELECT 1$function$', '$function$ SELECT 7 $function$') }, other, procedure]);
      });

      it('one that isn\'t there anymore is not created again', async () => {
         const infos = await read('tab');
         await rows(`DROP FUNCTION ${S}.tab(integer, text)`);
         await expect(place.client.alterFunction({ func: { ...infos, schema: SCHEMA, oldName: 'tab' } })).rejects.toThrow('tab');
         expect(await stored('tab')).toEqual([]);
      });

      it('a trigger function keeps its options', async () => {
         const before = await definition('trg');
         const infos = await read('trg');
         await place.client.alterTriggerFunction({ func: { ...infos, schema: SCHEMA, oldName: 'trg', sql: infos.sql.replace('NEW', 'OLD') } });
         expect(await definition('trg')).toBe(before.replace('RETURN NEW', 'RETURN OLD'));
         await place.client.alterTriggerFunction({ func: { ...await read('trg'), schema: SCHEMA, oldName: 'trg', name: 'trg2' } });
         expect(await stored('trg')).toEqual([]);
         expect(await stored('trg2')).toHaveLength(1);
      });

      it('can be run with the values of the window', async () => {
         const { parameters } = await read('clauses');
         await save('clauses', () => ({ name: 'mixedCase' }));
         const sql = buildFunctionCall('pg', 'mixedCase', buildRoutineArguments('pg', parameters, ['5', '{7,8}']), SCHEMA);
         expect(await rows(sql)).toEqual([{ mixedCase: '7' }]);
      });

      it('output parameters', async () => {
         const call = async (name: string, values: string[], isProcedure = true) => {
            const parameters = callParameters('pg', (await read(name, isProcedure)).parameters, isProcedure);
            const args = buildRoutineArguments('pg', parameters, values);
            return await rows((isProcedure ? buildProcedureCall : buildFunctionCall)('pg', name, args, SCHEMA));
         };
         const body = '$$ BEGIN b := b || a; END $$';
         expect(await call('proc', ['1', 'y'])).toEqual([{ b: 'y1' }]);
         expect(await call('proc', ['1'])).toEqual([{ b: 'x1' }]);
         await rows(`CREATE PROCEDURE ${S}.io(a integer, INOUT b text) LANGUAGE plpgsql AS ${body}`);
         expect(await call('io', ['1', 'y'])).toEqual([{ b: 'y1' }]);
         expect(await call('io', ['1'])).toEqual([{ b: null }]);
         await rows(`CREATE PROCEDURE ${S}.io(a text, INOUT b text) LANGUAGE plpgsql AS ${body}`);
         expect(await call('io', ['1', 'y'])).toEqual([{ b: 'y1' }]);
         await rows(`CREATE FUNCTION ${S}.fio(a integer, OUT c integer, INOUT b text) LANGUAGE plpgsql AS $$ BEGIN b := b || a; c := 3; END $$`);
         expect(await call('fio', ['1', 'y'], false)).toEqual([{ fio: '(3,y1)' }]);
      });

      it('output parameters without a value (PostgreSQL 14)', async ({ skip }) => {
         const [{ version }] = await rows('SELECT current_setting(\'server_version_num\')::int AS version');
         if (version < 140000) skip();
         const call = async (name: string, values: string[]) => await rows(buildProcedureCall('pg', name,
            buildRoutineArguments('pg', callParameters('pg', (await read(name, true)).parameters, true), values), SCHEMA));
         await rows(`CREATE PROCEDURE ${S}.placeholders(OUT c integer, a integer, OUT "D" date, INOUT b text DEFAULT 'x') LANGUAGE plpgsql AS $$ BEGIN c := a; b := b || a; END $$`);
         await rows(`CREATE PROCEDURE ${S}.only(OUT c integer) LANGUAGE plpgsql AS $$ BEGIN c := 4; END $$`);
         expect(await call('placeholders', [undefined, '1', undefined, 'y'])).toEqual([{ c: 1, D: null, b: 'y1' }]);
         expect(await call('placeholders', [undefined, '1'])).toEqual([{ c: 1, D: null, b: 'x1' }]);
         expect(await call('only', [])).toEqual([{ c: 4 }]);
         await rows(`CREATE PROCEDURE ${S}.only(a text, OUT c integer) LANGUAGE plpgsql AS $$ BEGIN c := 5; END $$`);
         const { parameters } = await place.client.getRoutineInformations({ schema: SCHEMA, routine: 'only', overload: 'text' });
         expect(await rows(buildProcedureCall('pg', 'only', buildRoutineArguments('pg', callParameters('pg', parameters, true), ['5']), SCHEMA))).toEqual([{ c: 5 }]);
      });

      describe('with the same name', () => {
         const INT = { schema: SCHEMA, func: 'over', overload: 'integer' };
         const TEXT = { schema: SCHEMA, func: 'over', overload: 'text, text' };
         /** What the explorer shows */
         const listed = async (kind: 'functions' | 'procedures', name: string) => {
            const structure = await place.client.getStructure(new Set([SCHEMA]));
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const elements: any[] = structure.find((schema: any) => schema.name === SCHEMA)[kind];
            return elements.filter(element => element.name === name).map(({ overload }) => overload);
         };
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const info = (params: typeof INT) => place.client.getFunctionInformations(params) as Promise<any>;

         it('each one is told by its types, and only where it\'s needed', async () => {
            expect(await listed('functions', 'over')).toEqual(['integer', 'text, text']);
            expect(await listed('functions', 'used')).toEqual([undefined]);
            expect(await listed('procedures', 'over')).toEqual([undefined]);
            await rows(`CREATE FUNCTION ${S}.used() RETURNS integer LANGUAGE sql AS 'SELECT 1'`);
            await rows(`CREATE FUNCTION ${S}.used(a ${S}."Code"[], b "char", OUT c integer, VARIADIC d text[]) LANGUAGE sql AS 'SELECT 1'`);
            expect(await listed('functions', 'used')).toEqual(['', `"${SCHEMA}"."Code"[], "char", text[]`, 'integer']);
            for (const overload of await listed('functions', 'used'))
               expect((await info({ schema: SCHEMA, func: 'used', overload })).sql).toContain('SELECT');
         });

         it('each one is read, saved and dropped alone', async () => {
            const [int, text, procedure] = await stored('over');
            expect((await info(INT)).sql).toContain('SELECT 1');
            const infos = await info(TEXT);
            expect(infos.sql).toContain('\'2\'');
            await place.client.alterFunction({ func: { ...infos, sql: '$function$ SELECT \'9\' $function$', schema: SCHEMA, oldName: 'over' } });
            expect(await stored('over')).toEqual([int, { ...text, definition: expect.stringContaining('\'9\'') }, procedure]);
            await expect(place.client.dropFunction({ schema: SCHEMA, func: 'over' })).rejects.toThrow('more than one');
            await place.client.dropFunction(TEXT);
            expect(await stored('over')).toEqual([int, procedure]);
            await expect(info(TEXT)).rejects.toThrow('over');
            await expect(place.client.dropFunction(TEXT)).rejects.toThrow('over');
            await place.client.dropFunction({ schema: SCHEMA, func: 'over' });
            expect(await stored('over')).toEqual([procedure]);
         });

         it('procedures too', async () => {
            await rows(`CREATE PROCEDURE ${S}.over(INOUT k text) LANGUAGE sql AS 'SELECT ''4'''`);
            expect(await listed('procedures', 'over')).toEqual(['boolean', 'text']);
            expect((await place.client.getRoutineInformations({ schema: SCHEMA, routine: 'over', overload: 'text' })).sql).toContain('4');
            await place.client.dropRoutine({ schema: SCHEMA, routine: 'over', overload: 'text' });
            expect(await listed('procedures', 'over')).toEqual([undefined]);
         });

         it('a change tells how the saved one is found', async () => {
            const edited = async (params: typeof INT, changes: object) =>
               await place.client.alterFunction({ func: { ...await info(params), schema: SCHEMA, oldName: params.func, ...changes } });
            const { parameters } = await info(INT);
            expect(await edited(INT, { sql: '$$ SELECT 5 $$' })).toEqual({ overload: 'integer' });
            expect(await edited(INT, { parameters: [{ ...parameters[0], type: 'BIGINT' }] })).toEqual({ overload: 'bigint' });
            expect(await edited({ ...INT, overload: 'bigint' }, { name: 'alone' })).toEqual({ overload: undefined });
            // The name of another one
            expect(await edited({ ...INT, func: 'alone', overload: undefined }, { name: 'used' })).toEqual({ overload: 'bigint' });
         });

         it('a new one tells it too', async () => {
            const created = { schema: SCHEMA, name: 'over', definer: '', deterministic: false, dataAccess: '', security: 'INVOKER', language: 'sql', returns: 'INTEGER', returnsLength: '', sql: '$$ SELECT 1 $$' };
            const parameters = [{ _antares_id: 'a', context: 'IN', name: 'a', type: 'BIGINT', length: '' }];
            expect(await place.client.createFunction({ ...created, parameters })).toEqual({ overload: 'bigint' });
            expect(await place.client.createFunction({ ...created, name: 'single', parameters })).toEqual({ overload: undefined });
            expect(await place.client.createRoutine({ ...created, parameters: [{ ...parameters[0], type: 'DATE' }] })).toEqual({ overload: 'date' });
         });

         it('the one that is run is the chosen one', async () => {
            await rows(`CREATE FUNCTION ${S}.run(a integer, b integer DEFAULT 1) RETURNS text LANGUAGE sql AS 'SELECT ''int'''`);
            await rows(`CREATE FUNCTION ${S}.run(a text) RETURNS text LANGUAGE sql AS 'SELECT ''text'''`);
            await rows(`CREATE FUNCTION ${S}.run(a ${S}."Code", VARIADIC b integer[]) RETURNS text LANGUAGE sql AS 'SELECT ''many'''`);
            const run = async (overload: string, values: (string | undefined)[]) => {
               const { parameters } = await info({ schema: SCHEMA, func: 'run', overload });
               return (await rows(buildFunctionCall('pg', 'run', buildRoutineArguments('pg', parameters, values), SCHEMA)))[0].run;
            };
            expect(await run('integer, integer', ['5'])).toBe('int');
            expect(await run('integer, integer', [undefined])).toBe('int');
            expect(await run('text', ['5'])).toBe('text');
            expect(await run(`"${SCHEMA}"."Code", integer[]`, ['5', '{1,2}'])).toBe('many');
         });
      });

      it('the code written without quotes', async ({ skip }) => {
         const [{ version }] = await rows('SELECT current_setting(\'server_version_num\')::int AS version');
         if (version < 140000) skip();
         await rows(`CREATE FUNCTION ${S}.std(a integer) RETURNS integer LANGUAGE sql IMMUTABLE RETURN a + 1`);
         await rows(`CREATE PROCEDURE ${S}.atomic(a integer) LANGUAGE sql BEGIN ATOMIC SELECT a; SELECT 2; END`);
         const before = [await stored('std'), await stored('atomic')];
         expect((await read('std')).sql).toBe('RETURN (a + 1)');
         await save('std');
         await save('atomic', undefined, true);
         expect([await stored('std'), await stored('atomic')]).toEqual(before);
         await save('std', () => ({ sql: 'RETURN a + 2' }));
         expect(await definition('std')).toContain('RETURN (a + 2)');
      });
   });
}
