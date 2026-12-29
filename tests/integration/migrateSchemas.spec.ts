/**
 * Migration scripts on real servers. After a whole script the destination must have no differences from the source, whatever
 * the direction, and the rows of the tables that stay are still there. The script runs as in a query tab.
 */
import { getTestProfile } from 'common/libs/testConnections';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import customizations from '../../src/common/customizations';
import { writeMigration } from '../../src/main/libs/schemaDiff/writeMigration';
import { runIn, scenarios } from './helpers/diffScenarios';
import { getTestEngines } from './helpers/engines';
import { differences, migrate, runScript, scriptFor } from './helpers/migrate';
import { migrationCases } from './helpers/migrationCases';
import { openPlace, Place } from './helpers/places';

const SRC = 'it_mig_src';
const DST = 'it_mig_dst';
const engines = getTestEngines().filter(({ name }) => customizations[name].schemaMigration);

for (const engine of engines) {
   describe.sequential(`${engine.name} migration`, () => {
      const scenario = scenarios[engine.name];
      let source: Place;
      let target: Place;
      const run = (place: Place, statements: string[]) => runIn(place, engine.name, statements);
      const rows = async (place: Place, sql: string) => {
         const prefix = engine.name === 'firebird' ? '' : `${place.client.dialect.quoteIdentifier(place.schema)}.`;
         const { rows: found } = await place.client.raw(sql.replaceAll('$', prefix).replaceAll('@', `${place.schema}.`), { split: false });
         return found.map((row: object) => Object.values(row));
      };

      beforeAll(async () => {
         source = await openPlace(engine, SRC);
         target = await openPlace(engine, DST);
      });
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('creates everything in an empty schema', async () => {
         await source.reset();
         await target.reset();
         await run(source, [...scenario.setup, ...scenario.both ?? []]);
         await migrate(source, target, { options: { comments: true, collation: true } });
         expect(await differences(source, target, { comments: true, collation: true })).toEqual([]);
      });

      it('undoes the changes of the destination, and does them again in the source', async () => {
         await run(target, scenario.changes);
         expect(await differences(source, target)).not.toEqual([]);
         await migrate(source, target);
         expect(await differences(source, target)).toEqual([]);
         await run(source, scenario.changes);
         await migrate(source, target);
         expect(await differences(source, target)).toEqual([]);
      });

      describe('of a schema where the changes depend on each other', () => {
         const change = migrationCases[engine.name];
         const start = async () => {
            await source.reset();
            await target.reset();
            await run(source, change.after);
            await run(target, change.before);
         };

         it('keeps the rows and leaves no differences', async () => {
            await start();
            await migrate(source, target, change);
            expect(await differences(source, target)).toEqual([]);
            for (const [sql, expected] of change.rows) expect(await rows(target, sql), sql).toEqual(expected);
         });

         it('works in the opposite direction', async () => {
            await start();
            const renames = change.renames.map(({ kind, table, from, to }) => ({ kind, table, from: to, to: from }));
            await migrate(target, source, { renames });
            expect(await differences(target, source)).toEqual([]);
         });
      });

      describe('of what is chosen', () => {
         /** The table is created again: the script has all its columns, and a DROP TABLE */
         const isRebuilt = ['sqlite', 'duckdb'].includes(engine.name);
         const note = (text: string) => ({
            mysql: [`ALTER TABLE $t COMMENT '${text}'`],
            maria: [`ALTER TABLE $t COMMENT '${text}'`],
            mssql: [`EXEC sp_addextendedproperty 'MS_Description', '${text}', 'SCHEMA', '@@', 'TABLE', 't'`]
         } as Record<string, string[]>)[engine.name] ?? (engine.name === 'sqlite' ? [] : [`COMMENT ON TABLE $t IS '${text}'`]);
         const start = async () => {
            await source.reset();
            await target.reset();
            await run(source, ['CREATE TABLE $t (a varchar(20), b int NOT NULL, c int, d int DEFAULT 0 NOT NULL)', 'CREATE INDEX by_c ON $t (c)', 'CREATE TABLE $new (id int)', ...note('new').map(sql => sql.replace('@@', source.schema))]);
            await run(target, ['CREATE TABLE $t (a varchar(10), b int, old int, d int DEFAULT 0 NOT NULL)', 'CREATE TABLE $gone (id int)', ...note('own').map(sql => sql.replace('@@', target.schema)), 'INSERT INTO $t (a, b, old) VALUES (\'x\', NULL, 1)']);
         };

         it('leaves the rest and what the comparison ignores', async () => {
            await start();
            const { script } = await scriptFor(source, target, { except: label => /old|gone|column change b/i.test(label) });
            expect(script).not.toMatch(isRebuilt ? /gone/i : /old|gone|DROP TABLE/i);
            await runScript(target, script);
            expect(await differences(source, target)).toEqual(expect.arrayContaining([expect.stringMatching(/gone drop/i)]));
            expect(await rows(target, 'SELECT a, b, old, c FROM $t')).toEqual([['x', null, 1, null]]);
            const { tables } = (await scriptFor(source, target)).params.snapshots.target;
            expect(tables.find(({ name }) => name.toLowerCase() === 't').comment).toBe(engine.name === 'sqlite' ? undefined : 'own');
         });

         it('is all undone by an error where the engine can, and is finished by another script where it can\'t', async () => {
            await start();
            const before = await differences(source, target);
            const { script } = await scriptFor(source, target);
            await expect(runScript(target, script)).rejects.toThrow();
            const after = await differences(source, target);
            if (['pg', 'mssql', 'sqlite', 'duckdb'].includes(engine.name)) expect(after).toEqual(before);
            expect(await rows(target, 'SELECT a FROM $t')).toEqual([['x']]);
            await run(target, ['UPDATE $t SET b = 0']);
            await migrate(source, target);
            expect(await differences(source, target)).toEqual([]);
         });

         it('is not written if an object of it changed after the comparison', async () => {
            await start();
            const { params } = await scriptFor(source, target, { except: label => !/^table t /i.test(label) });
            await run(target, ['CREATE TABLE $other (id int)']);
            expect(await writeMigration(target.client, params, { tabUid: 'mig-3' })).toHaveProperty('script');
            await run(target, ['ALTER TABLE $t ADD late int']);
            expect(await writeMigration(target.client, params, { tabUid: 'mig-3' })).toEqual({ changed: [engine.name === 'firebird' ? 'T' : 't'] });
         });
      });

      it.runIf(['mysql', 'maria'].includes(engine.name))('stops before a value that doesn\'t fit, also on a server that is not strict', async () => {
         await source.reset();
         await target.reset();
         const code = ['CREATE PROCEDURE $p() SELECT 1'];
         await run(source, ['CREATE TABLE $t (a VARCHAR(4))', ...code]);
         await run(target, ['CREATE TABLE $t (a VARCHAR(20))', 'INSERT INTO $t VALUES (\'long text\')']);
         const [{ mode }] = (await target.client.raw('SELECT @@GLOBAL.sql_mode AS mode')).rows;
         await target.client.raw('SET GLOBAL sql_mode = \'NO_ENGINE_SUBSTITUTION\'');
         const loose = await engine.connect();
         const modeOf = async () => (await loose.raw('SELECT @@SESSION.sql_mode AS mode')).rows[0].mode;
         try {
            const { script } = await scriptFor(source, target);
            await expect(loose.raw(script, { schema: DST, split: true })).rejects.toThrow();
            expect(await rows(target, 'SELECT a FROM $t')).toEqual([['long text']]);

            await target.reset();
            await run(target, ['CREATE TABLE $t (a VARCHAR(20))', 'INSERT INTO $t VALUES (\'text\')']);
            await loose.raw('SET SESSION sql_mode = \'NO_ENGINE_SUBSTITUTION\'');
            await loose.raw((await scriptFor(source, target)).script, { schema: DST, split: true });
            expect(await differences(source, target)).toEqual([]);
            expect(await modeOf()).toBe('NO_ENGINE_SUBSTITUTION');
            // A routine keeps the mode it was created with
            const { rows: [routine] } = await loose.raw(`SELECT SQL_MODE AS mode FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = '${DST}'`);
            expect(routine.mode).toBe('NO_ENGINE_SUBSTITUTION');
         }
         finally {
            await loose.destroy();
            await target.client.raw(`SET GLOBAL sql_mode = '${mode}'`);
         }
      });

      it('empties a schema', async () => {
         await source.reset();
         await migrate(source, target);
         expect(await differences(source, target)).toEqual([]);
      });
   });
}

describe.runIf(['mysql', 'maria'].every(name => getTestEngines().some(engine => engine.name === name))).sequential('between MySQL and MariaDB', () => {
   for (const names of [['mysql', 'maria'], ['maria', 'mysql']] as const) {
      it(`migrates from ${names.join(' to ')}`, async () => {
         const [source, target] = await Promise.all(names.map((name, i) => openPlace(getTestEngines().find(engine => engine.name === name), [SRC, DST][i])));
         try {
            await source.reset();
            await target.reset();
            const { before, after, renames, fills } = migrationCases.mysql;
            await runIn(source, 'mysql', after);
            await runIn(target, 'mysql', before);
            await migrate(source, target, { renames, fills });
            // MySQL 5.7 has no checks
            const noChecks = getTestProfile() === 'legacy' && names[1] === 'mysql';
            expect(await differences(source, target)).toEqual(noChecks ? ['table parent change mayFail', '  check high create mayFail'] : []);
         }
         finally {
            await source.close();
            await target.close();
         }
      });
   }
});
