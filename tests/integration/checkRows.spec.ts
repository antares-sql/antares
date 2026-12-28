/**
 * Rows of the destination that stop a migration, counted before it. The counts are compared with what the server does: where
 * there are some the script of that table fails, where there are none it works.
 */
import { DataCheck, DiffRename } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { getTestProfile } from 'common/libs/testConnections';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import customizations from '../../src/common/customizations';
import { checkRows } from '../../src/main/libs/schemaDiff/checkRows';
import { runIn } from './helpers/diffScenarios';
import { EngineName, getTestEngines } from './helpers/engines';
import { labelOf, read, runScript, scriptFor } from './helpers/migrate';
import { openPlace, Place } from './helpers/places';

const engines = getTestEngines().filter(({ name }) => customizations[name].schemaMigration);
const OPTIONS = { columnOrder: false, comments: false, collation: false, definer: false, tableOptions: false };

interface Case {
   /** Its tables, the first one is the one checked */
   tables: string[];
   before: string[];
   after: string[];
   /** Makes the rows right */
   fix: string[];
   /** By label, only the ones with a count */
   counts: Record<string, number | null>;
}

/** MySQL 5.7 reads the checks and forgets them */
const hasChecks = (name: EngineName) => name !== 'mysql' || getTestProfile() !== 'legacy';

const isMySQL = (name: EngineName) => ['mysql', 'maria'].includes(name);

const casesOf = (name: EngineName): Case[] => {
   const only = (names: EngineName[], ...cases: Case[]) => names.includes(name) ? [] : cases;
   const pick = <T>(values: Partial<Record<EngineName, T>>, other: T): T => values[name] ?? other;
   const cases: Case[] = [
      {
         tables: ['t_null'],
         before: ['CREATE TABLE $t_null (a int, n int)', 'INSERT INTO $t_null VALUES (NULL, 1)', 'INSERT INTO $t_null VALUES (NULL, 2)', 'INSERT INTO $t_null VALUES (1, 3)'],
         after: ['CREATE TABLE $t_null (a int NOT NULL, n int)'],
         fix: ['UPDATE $t_null SET a = 0 WHERE a IS NULL'],
         counts: { 'column change a nulls': 2 }
      },
      {
         tables: ['t_dup'],
         before: ['CREATE TABLE $t_dup (a int, b int)', ...['1, 1', '1, 1', '2, NULL', '2, NULL', '3, 3', 'NULL, NULL'].map(row => `INSERT INTO $t_dup VALUES (${row})`)],
         after: ['CREATE TABLE $t_dup (a int, b int, CONSTRAINT uq_dup UNIQUE (a, b))'],
         fix: ['DELETE FROM $t_dup WHERE a < 3'],
         counts: { 'index create duplicates': pick({ mssql: 4, firebird: 4 }, 2) }
      },
      {
         tables: ['t_two_nulls'],
         before: ['CREATE TABLE $t_two_nulls (a int, b int)', 'INSERT INTO $t_two_nulls VALUES (NULL, NULL)', 'INSERT INTO $t_two_nulls VALUES (NULL, NULL)'],
         after: ['CREATE TABLE $t_two_nulls (a int, b int, CONSTRAINT uq_two UNIQUE (a, b))'],
         fix: ['DELETE FROM $t_two_nulls'],
         counts: { 'index create duplicates': pick({ mssql: 2 }, 0) }
      },
      {
         tables: ['t_fk', 't_fk_parent'],
         before: ['CREATE TABLE $t_fk_parent (id int NOT NULL PRIMARY KEY)', 'CREATE TABLE $t_fk (p int)', 'INSERT INTO $t_fk_parent VALUES (1)', ...['1', '2', '3', 'NULL'].map(value => `INSERT INTO $t_fk VALUES (${value})`)],
         after: ['CREATE TABLE $t_fk_parent (id int NOT NULL PRIMARY KEY)', 'CREATE TABLE $t_fk (p int, CONSTRAINT fk_one FOREIGN KEY (p) REFERENCES #t_fk_parent (id))'],
         fix: ['DELETE FROM $t_fk WHERE p > 1'],
         counts: { 'foreign create orphans': 2 }
      },
      {
         tables: ['t_fk_new', 't_new_parent'],
         before: ['CREATE TABLE $t_fk_new (p int)', 'INSERT INTO $t_fk_new VALUES (1)', 'INSERT INTO $t_fk_new VALUES (NULL)'],
         after: ['CREATE TABLE $t_new_parent (id int NOT NULL PRIMARY KEY)', 'CREATE TABLE $t_fk_new (p int, CONSTRAINT fk_two FOREIGN KEY (p) REFERENCES #t_new_parent (id))'],
         fix: ['DELETE FROM $t_fk_new WHERE p = 1'],
         counts: { 'foreign create orphans': 1 }
      },
      {
         tables: ['t_check'],
         before: ['CREATE TABLE $t_check (n int)', 'INSERT INTO $t_check VALUES (1)', 'INSERT INTO $t_check VALUES (-1)', 'INSERT INTO $t_check VALUES (NULL)'],
         after: ['CREATE TABLE $t_check (n int, CONSTRAINT ck_one CHECK (n > 0))'],
         fix: ['DELETE FROM $t_check WHERE n < 0'],
         counts: { 'check create invalidRows': 1 }
      },
      // The rows get the default before the check, but not in SQL Server
      {
         tables: ['t_default'],
         before: ['CREATE TABLE $t_default (n int)', 'INSERT INTO $t_default VALUES (1)', 'INSERT INTO $t_default VALUES (2)'],
         after: ['CREATE TABLE $t_default (n int, added int DEFAULT 0, CONSTRAINT ck_added CHECK (added > 0 OR n > 5))'],
         fix: ['UPDATE $t_default SET n = 6'],
         counts: { 'check create invalidRows': name === 'mssql' ? 0 : 2 }
      },
      {
         tables: ['t_empty_column'],
         before: ['CREATE TABLE $t_empty_column (n int)', 'INSERT INTO $t_empty_column VALUES (1)', 'INSERT INTO $t_empty_column VALUES (1)'],
         after: ['CREATE TABLE $t_empty_column (n int, added int, CONSTRAINT uq_added UNIQUE (added), CONSTRAINT ck_empty CHECK (added > 0))'],
         fix: ['DELETE FROM $t_empty_column'],
         counts: { 'index create duplicates': pick({ mssql: 2 }, 0), 'check create invalidRows': 0 }
      },
      ...only(['duckdb'], {
         tables: ['t_short'],
         before: ['CREATE TABLE $t_short (a varchar(20))', ...['abc', 'abcd', 'abc  '].map(value => `INSERT INTO $t_short VALUES ('${value}')`)],
         after: ['CREATE TABLE $t_short (a varchar(3))'],
         fix: [isMySQL(name) ? 'DELETE FROM $t_short WHERE CHAR_LENGTH(a) > 3' : 'DELETE FROM $t_short WHERE a = \'abcd\''],
         counts: { 'column change a shorterType': name === 'sqlite' ? 0 : isMySQL(name) ? 2 : 1 }
      }),
      {
         tables: ['t_small'],
         before: ['CREATE TABLE $t_small (a bigint, b decimal(10,2))', 'INSERT INTO $t_small VALUES (1, 9999.99)', 'INSERT INTO $t_small VALUES (100000, 10000)', 'INSERT INTO $t_small VALUES (NULL, -10000)'],
         after: ['CREATE TABLE $t_small (a smallint, b decimal(6,2))'],
         // Not deleted: DuckDB converts those rows too for a while
         fix: ['UPDATE $t_small SET a = 1, b = 1'],
         counts: name === 'sqlite' ? { 'column change a shorterType': 0, 'column change b shorterType': 0 } : { 'column change a shorterType': 1, 'column change b shorterType': 2 }
      },
      {
         tables: ['t_required'],
         before: ['CREATE TABLE $t_required (a int)', 'INSERT INTO $t_required VALUES (1)', 'INSERT INTO $t_required VALUES (2)'],
         after: ['CREATE TABLE $t_required (a int, b int NOT NULL)'],
         fix: ['DELETE FROM $t_required'],
         counts: { 'column create b missingValues': 2 }
      },
      {
         tables: ['t_moved'],
         before: ['CREATE TABLE $t_moved (old_name int, n int)', 'INSERT INTO $t_moved VALUES (NULL, 1)', 'INSERT INTO $t_moved VALUES (-5, 2)', 'INSERT INTO $t_moved VALUES (-5, 3)'],
         after: ['CREATE TABLE $t_moved (new_name int NOT NULL, n int, CONSTRAINT ck_moved CHECK (new_name > 0), CONSTRAINT uq_moved UNIQUE (new_name))'],
         fix: ['DELETE FROM $t_moved WHERE n > 1', 'UPDATE $t_moved SET old_name = 5'],
         counts: { 'column change new_name nulls': 1, 'index create duplicates': 2, 'check create invalidRows': 2 }
      }
   ];
   if (hasChecks(name)) return cases;
   return cases.map(item => ({ ...item, counts: Object.fromEntries(Object.entries(item.counts).filter(([label]) => !label.startsWith('check'))) }))
      .filter(({ counts }) => Object.keys(counts).length);
};

const renamesOf = (name: EngineName): DiffRename[] => {
   const of = (text: string) => name === 'firebird' ? text.toUpperCase() : text;
   return [{ kind: 'column', table: of('t_moved'), from: of('old_name'), to: of('new_name') }];
};

for (const engine of engines) {
   describe.sequential(`${engine.name} rows that stop a migration`, () => {
      const cases = casesOf(engine.name);
      const renames = renamesOf(engine.name);
      let source: Place;
      let target: Place;
      // SQLite, DuckDB and Firebird don't take the schema after REFERENCES
      const run = (place: Place, statements: string[]) => runIn(place, engine.name, statements.map(sql => sql.replace(/#/g, ['pg', 'mssql', 'mysql', 'maria'].includes(engine.name) ? '$' : '')));

      const check = async (onProgress?: (done: number, total: number) => void) => {
         const snapshots = await read(source, target);
         const checks = await checkRows(target.client, { snapshots, options: OPTIONS, renames }, { tabUid: 'check-1', onProgress });
         return Object.fromEntries(Object.entries(checks).flatMap(([key, list]) => list.map((item): [string, DataCheck] => [`${labelOf(key).toLowerCase()} ${item.reason}`, item])));
      };
      const countsOf = (checks: Record<string, DataCheck>, { tables: [table] }: Case) => Object.fromEntries(Object.entries(checks)
         .filter(([label]) => label.startsWith(`table ${table} `)).map(([label, { rows }]) => [label.replace(`table ${table} `, '').replace(/^(index|foreign|check) create .*?(\w+)$/, '$1 create $2'), rows]));
      const migrateOnly = async ({ tables }: Case) => {
         // A change of name can't be left out
         const { script } = await scriptFor(source, target, { renames: tables[0] === 't_moved' ? renames : [], except: label => !tables.some(table => new RegExp(`^table ${table}( |$)`, 'i').test(label)) });
         await runScript(target, script);
      };

      beforeAll(async () => {
         source = await openPlace(engine, 'it_rows_src');
         target = await openPlace(engine, 'it_rows_dst');
         await source.reset();
         await target.reset();
         await run(source, cases.flatMap(({ after }) => after));
         await run(target, cases.flatMap(({ before }) => before));
      });
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('are counted', async () => {
         const checks = await check();
         for (const item of cases) expect.soft(countsOf(checks, item), item.tables[0]).toEqual(item.counts);
      });

      it('tell how far it is', async () => {
         const progress: [number, number][] = [];
         await check((done, total) => progress.push([done, total]));
         expect(progress.length).toBeGreaterThan(5);
         expect(progress.at(-1)[0]).toBe(progress.at(-1)[1]);
      });

      it('are the ones the script fails for', async () => {
         const checks = await check();
         for (const item of cases) {
            const own = Object.entries(checks).filter(([label]) => label.startsWith(`table ${item.tables[0]} `)).map(([, value]) => value);
            const outcome = await migrateOnly(item).then(() => 'works', (err: Error) => `fails: ${err.message}`);
            if (own.some(({ isTolerated, rows }) => isTolerated && rows)) continue;
            expect.soft(outcome, item.tables[0]).toMatch(own.some(({ rows }) => rows) ? /^fails/ : /^works/);
         }
      });

      it('are none after they are right', async () => {
         await target.reset();
         await run(target, cases.flatMap(({ before, fix }) => [...before, ...fix]));
         const checks = await check();
         expect(Object.entries(checks).filter(([, { rows }]) => rows)).toEqual([]);
         for (const item of cases) await migrateOnly(item);
      });

      it('or lose something are counted too', async () => {
         await source.reset();
         await target.reset();
         await run(source, ['CREATE TABLE $t (a int)']);
         await run(target, ['CREATE TABLE $t (a varchar(20), b int)', 'INSERT INTO $t VALUES (NULL, 1)', 'INSERT INTO $t VALUES (\'7\', NULL)', 'INSERT INTO $t VALUES (\'8\', NULL)', 'CREATE TABLE $gone (id int)', 'INSERT INTO $gone VALUES (1)', 'INSERT INTO $gone VALUES (NULL)']);
         const checks = await check();
         expect(Object.fromEntries(Object.entries(checks).map(([label, { rows }]) => [label, rows]))).toEqual({
            'table t column change a lossyConversion': 2, 'table t column drop b dropColumn': 1, 'table gone dropTable': 2
         });
      });

      it('can\'t be counted for what is not there anymore', async () => {
         const snapshots = await read(source, target);
         await run(target, ['DROP TABLE $gone']);
         await expect(checkRows(target.client, { snapshots, options: OPTIONS, renames: [] }, { tabUid: 'check-1' })).rejects.toThrow();
      });

      it('are not read once it\'s stopped', async () => {
         const snapshots = await read(source, target);
         const controller = new AbortController();
         controller.abort();
         await expect(checkRows(target.client, { snapshots, options: OPTIONS, renames: [] }, { tabUid: 'check-1', signal: controller.signal })).rejects.toThrow(/abort/i);
      });

      it('change nothing', async () => {
         const snapshots = await read(source, target);
         expect(compareSchemas(snapshots.source, snapshots.target).objects.map(({ status }) => status)).toEqual(['change']);
         expect(isMySQL(engine.name) || snapshots.target.tables.length === 1).toBe(true);
      });
   });
}
