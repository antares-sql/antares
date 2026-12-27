/**
 * Copy of a schema to another connection of the same type, with the task of the app: nothing is written without the
 * consent of the user, and a copy that doesn't end leaves what was there before.
 */
import Database = require('better-sqlite3');
import firebird = require('node-firebird');
import { conflictKey, CopyConflict, CopySchemaParams } from 'common/interfaces/copy';
import { ExportState } from 'common/interfaces/exporter';
import { TaskWarning } from 'common/interfaces/tasks';
import { getTestDatabases } from 'common/libs/testConnections';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createTargetSchema, dropEmptySchema, prepareCopy } from '../../src/main/libs/copy/prepareCopy';
import { createCopyTask } from '../../src/main/workers/transferTask';
import { createClient } from '../helpers/loadedEngines';
import { EngineName, getTestEngines } from './helpers/engines';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = any;

const SRC = 'it_copy_src';
const DST = 'it_copy_dst';

interface Place { client: Client; schema: string; reset: () => Promise<void>; close: () => Promise<void> }

const temporary = (name: string, extension: string) => path.join(os.tmpdir(), `antares-${name}-${process.pid}.${extension}`);

/** An empty schema for the test: a file (or a database) where there are no schemas */
async function openPlace (engine: ReturnType<typeof getTestEngines>[number], name: string): Promise<Place> {
   if (engine.name === 'sqlite') {
      const databasePath = temporary(name, 'db');
      const place: Place = {
         client: null,
         schema: 'main',
         reset: async () => {
            await place.client?.destroy();
            fs.rmSync(databasePath, { force: true });
            new Database(databasePath).close();
            place.client = createClient({ client: 'sqlite', uid: name, params: { databasePath, readonly: false } as never });
            await place.client.connect();
         },
         close: async () => {
            await place.client?.destroy();
            fs.rmSync(databasePath, { force: true });
         }
      };
      return place;
   }
   if (engine.name === 'firebird') {
      const { host, port, user, password } = getTestDatabases().firebird;
      const params = { host, port, user, password, database: `/var/lib/firebird/data/${name}.fdb` };
      const drop = () => new Promise<void>(resolve => {
         firebird.attach(params, (err, db) => err ? resolve() : db.drop(() => resolve()));
      });
      const place: Place = {
         client: null,
         schema: `${name}.fdb`,
         reset: async () => {
            await place.client?.destroy();
            await drop();
            await new Promise<void>((resolve, reject) => firebird.create(params, (err, db) => err ? reject(err) : db.detach(() => resolve())));
            place.client = createClient({ client: 'firebird', uid: name, params: params as never, poolSize: 1 });
            await place.client.connect();
         },
         close: async () => {
            await place.client?.destroy();
            await drop();
         }
      };
      return place;
   }

   const client: Client = await engine.connect();
   await client.loadServerVersion();
   const drop = async () => {
      const structure = await client.getStructure(new Set());
      if (structure.some((item: { name: string }) => item.name === name)) {
         if (engine.name === 'mssql') await emptySqlServer(client, name);
         await client.dropSchema({ database: name });
      }
   };
   return {
      client,
      schema: name,
      reset: async () => {
         await drop();
         await client.createSchema({ name });
      },
      close: async () => {
         await drop();
         await client.destroy();
      }
   };
}

async function emptySqlServer (client: Client, schema: string) {
   const objects = `SELECT o.type, QUOTENAME(s.name) + '.' + QUOTENAME(o.name) AS name, OBJECT_NAME(o.parent_object_id) AS parent
      FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id WHERE s.name = '${schema}'`;
   const { rows } = await client.raw(objects);
   const of = (types: string[]) => rows.filter((row: { type: string }) => types.includes(row.type.trim()));
   for (const { name, parent } of of(['F'])) await client.raw(`ALTER TABLE [${schema}].[${parent}] DROP CONSTRAINT ${name.split('.')[1]}`);
   for (const { name } of of(['V'])) await client.raw(`DROP VIEW ${name}`);
   for (const { name } of of(['P'])) await client.raw(`DROP PROCEDURE ${name}`);
   for (const { name } of of(['FN'])) await client.raw(`DROP FUNCTION ${name}`);
   for (const { name } of of(['U'])) await client.raw(`DROP TABLE ${name}`);
}

/** The main process and the task of the worker */
async function copy (source: Place, target: Place, params: Partial<CopySchemaParams> = {}, onMessage?: (type: string, cancel: () => void, payload: ExportState) => void) {
   const structure = await source.client.getStructure(new Set([source.schema]));
   const tables = structure.find((s: { name: string }) => s.name === source.schema).tables
      .filter((t: { type: string }) => t.type === 'table')
      .map((t: { name: string }) => ({ table: t.name, includeStructure: true, includeContent: true }));
   const all: CopySchemaParams = {
      taskId: 'copy',
      uid: 'src',
      targetUid: 'dst',
      schema: source.schema,
      targetSchema: target.schema,
      tables,
      includes: { functions: true, views: true, triggers: true, routines: true, schedulers: true },
      ...params
   };
   const prepared = await prepareCopy(source.client, target.client, all);
   if ('conflicts' in prepared) return { type: 'conflicts', conflicts: prepared.conflicts, warnings: [] as TaskWarning[] };

   const warnings: TaskWarning[] = [];
   return await new Promise<{ type: string; error?: string; conflicts?: CopyConflict[]; warnings: TaskWarning[] }>(resolve => {
      const handler = createCopyTask({
         send: ({ type, payload }) => {
            if (type === 'warning') warnings.push(payload);
            onMessage?.(type, () => handler({ type: 'cancel' }), payload);
            if (['end', 'cancel', 'error'].includes(type)) resolve({ type, error: type === 'error' ? payload : undefined, warnings });
         },
         logError: () => null,
         onClosed: () => null
      });
      handler({ type: 'init', ...prepared.data });
   });
}

interface Scenario {
   /** `$` is the schema with the dot, quoted, where the names need it */
   setup: string[];
   rows: string;
   /** A row numbered by the database after the copy */
   insert: string;
   /** Calls or reads the other objects */
   uses: string[];
   /** Rows of `child` that this check of the destination refuses */
   badTarget: string[];
   includes?: Record<string, boolean>;
}

const mysql: Scenario = {
   setup: [
      'CREATE TABLE $parent (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(50))',
      'CREATE TABLE $child (id INT AUTO_INCREMENT PRIMARY KEY, parent_id INT, name VARCHAR(50), CONSTRAINT fk_child FOREIGN KEY (parent_id) REFERENCES parent (id))',
      'INSERT INTO $parent (name) VALUES (\'a\'), (\'it\'\'s ; -- "x"\')',
      'INSERT INTO $child (parent_id, name) VALUES (1, \'x\'), (2, NULL)',
      'CREATE VIEW $v AS SELECT id, name FROM $child',
      'CREATE FUNCTION $f (a INT) RETURNS INT DETERMINISTIC RETURN a * 2',
      'CREATE PROCEDURE $p () BEGIN SELECT COUNT(*) AS n FROM child; END',
      'CREATE TRIGGER $tr BEFORE INSERT ON $child FOR EACH ROW BEGIN SET NEW.name = CONCAT(\'t:\', NEW.name); END'
   ],
   rows: 'SELECT id, parent_id, name FROM $child ORDER BY id',
   insert: 'INSERT INTO $child (parent_id, name) VALUES (1, \'new\')',
   uses: ['SELECT id, name FROM $v ORDER BY id', 'SELECT $f(4) AS n', 'CALL $p()'],
   badTarget: ['CREATE TABLE $other (id INT)', 'INSERT INTO $other VALUES (7)']
};

const scenarios: Record<EngineName, Scenario> = {
   mysql,
   maria: mysql,
   pg: {
      setup: [
         'CREATE TYPE $mood AS ENUM (\'ok\', \'bad\')',
         'CREATE TABLE $parent (id serial PRIMARY KEY, name text)',
         'CREATE TABLE $child (id int GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, parent_id int CONSTRAINT fk_child REFERENCES $parent (id), name text, m $mood)',
         'INSERT INTO $parent (name) VALUES (\'a\'), (\'it\'\'s ; -- "x"\')',
         'INSERT INTO $child (parent_id, name, m) VALUES (1, \'x\', \'ok\'), (2, NULL, NULL)',
         'CREATE VIEW $v AS SELECT id, name FROM $child',
         'CREATE FUNCTION $f (a int) RETURNS int LANGUAGE sql AS $$ SELECT a * 2 $$',
         'CREATE FUNCTION $plus (a int, b int) RETURNS int LANGUAGE sql AS $$ SELECT a + b $$',
         'CREATE AGGREGATE $total (int) (SFUNC = $plus, STYPE = int, INITCOND = \'0\')',
         'CREATE PROCEDURE $p () LANGUAGE plpgsql AS $$ BEGIN NULL; END $$',
         'CREATE FUNCTION $trf () RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.name := \'t:\' || NEW.name; RETURN NEW; END $$',
         'CREATE TRIGGER tr BEFORE INSERT ON $child FOR EACH ROW EXECUTE PROCEDURE $trf()'
      ],
      rows: 'SELECT id, parent_id, name, m::text AS m FROM $child ORDER BY id',
      insert: 'INSERT INTO $child (parent_id, name) VALUES (1, \'new\')',
      uses: ['SELECT id, name FROM $v ORDER BY id', 'SELECT $f(4) AS n', 'SELECT $total(id) AS n FROM $child', 'CALL $p()'],
      badTarget: ['CREATE TABLE $other (id int)', 'INSERT INTO $other VALUES (7)']
   },
   mssql: {
      setup: [
         'CREATE TABLE $parent (id int IDENTITY PRIMARY KEY, name nvarchar(50))',
         'CREATE TABLE $child (id int IDENTITY PRIMARY KEY, parent_id int, name nvarchar(50), CONSTRAINT fk_child FOREIGN KEY (parent_id) REFERENCES $parent (id))',
         'INSERT INTO $parent (name) VALUES (\'a\'), (\'it\'\'s ; -- "x"\')',
         'INSERT INTO $child (parent_id, name) VALUES (1, \'x\'), (2, NULL)',
         'CREATE VIEW $v AS SELECT 1 AS n',
         'CREATE FUNCTION $f (@a int) RETURNS int AS BEGIN RETURN @a * 2 END',
         'CREATE PROCEDURE $p AS SELECT 1 AS n',
         'CREATE TRIGGER $tr ON $child AFTER INSERT AS SET NOCOUNT ON'
      ],
      rows: 'SELECT id, parent_id, name FROM $child ORDER BY id',
      insert: 'INSERT INTO $child (parent_id, name) VALUES (1, \'new\')',
      uses: ['SELECT n FROM $v', 'SELECT $f(4) AS n', 'EXEC $p'],
      badTarget: ['CREATE TABLE $other (id int)', 'INSERT INTO $other VALUES (7)']
   },
   sqlite: {
      setup: [
         'CREATE TABLE $parent (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)',
         'CREATE TABLE $child (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES parent (id), name TEXT)',
         'INSERT INTO $parent (name) VALUES (\'a\'), (\'it\'\'s ; -- "x"\')',
         'INSERT INTO $child (parent_id, name) VALUES (1, \'x\'), (2, NULL)',
         'CREATE VIEW $v AS SELECT id, name FROM child',
         'CREATE TRIGGER $tr AFTER INSERT ON child BEGIN UPDATE parent SET name = \'t\' WHERE id = NEW.parent_id; END'
      ],
      rows: 'SELECT id, parent_id, name FROM $child ORDER BY id',
      insert: 'INSERT INTO $child (parent_id, name) VALUES (1, \'new\')',
      uses: ['SELECT id, name FROM $v ORDER BY id'],
      badTarget: ['CREATE TABLE $other (id INT)', 'INSERT INTO $other VALUES (7)'],
      includes: { views: true, triggers: true }
   },
   duckdb: {
      setup: [
         'CREATE TYPE $mood AS ENUM (\'ok\', \'bad\')',
         'CREATE SEQUENCE $child_seq',
         'CREATE TABLE $parent (id INTEGER PRIMARY KEY, name VARCHAR)',
         'CREATE TABLE $child (id INTEGER DEFAULT nextval(\'@child_seq\') PRIMARY KEY, parent_id INTEGER REFERENCES $parent (id), name VARCHAR)',
         'INSERT INTO $parent VALUES (1, \'a\'), (2, \'it\'\'s ; -- "x"\')',
         'INSERT INTO $child (parent_id, name) VALUES (1, \'x\'), (2, NULL)',
         'CREATE VIEW $v AS SELECT 1 AS n',
         'CREATE MACRO $f(a) AS a * 2',
         'CREATE MACRO $ft(a) AS TABLE SELECT a AS n'
      ],
      rows: 'SELECT id, parent_id, name FROM $child ORDER BY id',
      insert: 'INSERT INTO $child (parent_id, name) VALUES (1, \'new\')',
      uses: ['SELECT n FROM $v', 'SELECT $f(4) AS n', 'SELECT n FROM $ft(4)'],
      badTarget: ['CREATE TABLE $other (id INTEGER)', 'INSERT INTO $other VALUES (7)'],
      includes: { functions: true, views: true, triggers: true }
   },
   firebird: {
      setup: [
         'CREATE DOMAIN D_NAME AS VARCHAR(50)',
         'CREATE SEQUENCE SEQ_A',
         'CREATE EXCEPTION E_BAD \'bad\'',
         'CREATE TABLE "parent" (ID INTEGER NOT NULL PRIMARY KEY, NAME D_NAME)',
         'CREATE TABLE "child" ("id" INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, "parent_id" INTEGER, "name" D_NAME, CONSTRAINT FK_CHILD FOREIGN KEY ("parent_id") REFERENCES "parent" (ID))',
         'INSERT INTO "parent" VALUES (1, \'a\')',
         'INSERT INTO "parent" VALUES (2, \'it\'\'s ; -- "x"\')',
         'INSERT INTO "child" ("parent_id", "name") VALUES (1, \'x\')',
         'INSERT INTO "child" ("parent_id", "name") VALUES (2, NULL)',
         'CREATE VIEW "v" AS SELECT "id", "name" FROM "child"',
         'CREATE PROCEDURE "p" RETURNS (N INTEGER) AS BEGIN N = 8; SUSPEND; END',
         'CREATE TRIGGER "tr" FOR "child" BEFORE INSERT AS BEGIN NEW."name" = \'t:\' || NEW."name"; END'
      ],
      rows: 'SELECT "id", "parent_id", "name" FROM "child" ORDER BY "id"',
      insert: 'INSERT INTO "child" ("parent_id", "name") VALUES (1, \'new\')',
      uses: ['SELECT "id", "name" FROM "v" ORDER BY "id"', 'SELECT N FROM "p"'],
      badTarget: ['CREATE TABLE "other" (ID INTEGER)', 'INSERT INTO "other" VALUES (7)'],
      includes: { views: true, triggers: true, routines: true }
   }
};

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} copy`, () => {
      const scenario = scenarios[engine.name];
      const isFirebird = engine.name === 'firebird';
      let source: Place;
      let target: Place;

      const run = async (place: Place, sql: string) => {
         const text = sql
            .replace(/\$(?=[a-z])/g, () => isFirebird || engine.name === 'sqlite' ? '' : `${place.client.dialect.quoteIdentifier(place.schema)}.`)
            .replaceAll('@', () => sql.includes('nextval') ? `${place.schema}.` : '@');
         return (await place.client.raw(text, { split: false })).rows;
      };
      const setup = async (place: Place, statements: string[]) => {
         for (const sql of statements) await run(place, sql);
      };
      const names = async (place: Place) => {
         const structure = await place.client.getStructure(new Set([place.schema]));
         const { tables, functions, procedures, triggers, sequences = [] } = structure.find((s: { name: string }) => s.name === place.schema);
         return [tables, functions, procedures, triggers, sequences].flat().map((item: { name: string }) => item.name).sort();
      };
      const select = (place: Place, ...tables: string[]) => ({
         tables: tables.map(table => ({ table, includeStructure: true, includeContent: true })),
         includes: scenario.includes ?? { functions: true, views: true, triggers: true, routines: true }
      });

      beforeAll(async () => {
         source = await openPlace(engine, SRC);
         target = await openPlace(engine, DST);
         await source.reset();
         await setup(source, scenario.setup);
      });
      beforeEach(() => target.reset());
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('copies tables, rows and the other objects, and the next numbered row has the next number', async () => {
         const result = await copy(source, target);
         expect(result).toEqual({ type: 'end', error: undefined, warnings: [] });

         expect(await names(target)).toEqual(await names(source));
         expect(await run(target, scenario.rows)).toEqual(await run(source, scenario.rows));
         for (const sql of scenario.uses) expect(await run(target, sql), sql).toEqual(await run(source, sql));
         await run(target, scenario.insert);
         expect((await run(target, scenario.rows)).map((row: { id: number }) => Number(row.id))).toEqual([1, 2, 3]);
      });

      it('writes nothing over objects of the same name, until the user accepts it', async () => {
         await copy(source, target);
         await run(target, scenario.insert);
         const before = await run(target, scenario.rows);

         const refused = await copy(source, target);
         expect(refused.type).toBe('conflicts');
         expect(refused.conflicts.map(conflictKey)).toEqual(expect.arrayContaining(['table parent', 'table child', 'view v']));
         expect(await run(target, scenario.rows)).toEqual(before);
         // One not in the list shown to the user
         const partial = refused.conflicts.slice(1).map(conflictKey);
         expect((await copy(source, target, { replace: partial })).type).toBe('conflicts');
         expect(await run(target, scenario.rows)).toEqual(before);

         const replaced = await copy(source, target, { replace: refused.conflicts.map(conflictKey) });
         expect(replaced).toEqual({ type: 'end', error: undefined, warnings: [] });
         expect(await run(target, scenario.rows)).toEqual(await run(source, scenario.rows));
         expect(await names(target)).toEqual(await names(source));
      });

      it('an error in the middle removes only what the copy created', async () => {
         await setup(target, scenario.badTarget);
         const before = await names(target);
         // After tables and rows: an object of the source that can't be created in the destination
         const exporterError = await failingCopy();
         expect(exporterError.type).toBe('error');
         expect(exporterError.error).toContain('it_missing');
         expect(await names(target)).toEqual(before);
         expect(await run(target, isFirebird ? 'SELECT * FROM "other"' : 'SELECT * FROM $other')).toHaveLength(1);

         // Nothing left behind (types, sequences, domains): the same copy works after the error is gone
         expect((await copy(source, target)).type).toBe('end');
      });

      /** The script gets a statement that fails before its end */
      const failingCopy = async () => {
         const { SqlExporter } = await import('../../src/main/libs/exporters/sql/SqlExporter');
         const original = SqlExporter.prototype.writeString;
         let isWritten = false;
         SqlExporter.prototype.writeString = async function (this: Client, data: string) {
            await original.call(this, data);
            if (!isWritten && data.includes('CREATE') && /\bv\b/.test(data)) {
               isWritten = true;
               await original.call(this, `INSERT INTO ${isFirebird ? '"it_missing"' : 'it_missing'} VALUES (1)${engine.name === 'mssql' ? '\nGO\n' : ';\n'}`);
            }
         };
         try {
            return await copy(source, target);
         }
         finally {
            SqlExporter.prototype.writeString = original;
         }
      };

      it('a cancelled copy leaves nothing', async () => {
         await setup(target, scenario.badTarget);
         const before = await names(target);
         let isAsked = false;
         const result = await copy(source, target, {}, (type, cancel, state) => {
            if (type !== 'export-progress' || isAsked || state.currentItemIndex < 1) return;
            isAsked = true;
            cancel();
         });
         expect(result.type).toBe('cancel');
         expect(await names(target)).toEqual(before);
      });

      it('leaves out the foreign keys to tables that are not in the destination, and tells it', async () => {
         const result = await copy(source, target, { ...select(source, 'child'), includes: {} });
         expect(result.type).toBe('end');
         expect(result.warnings).toEqual([{ code: engine.name === 'sqlite' ? 'foreignKeyToMissing' : 'foreignKeySkipped', table: 'child', refTable: 'parent' }]);
         expect(await run(target, scenario.rows)).toEqual(await run(source, scenario.rows));

         // With the table already there the key is kept
         await target.reset();
         await copy(source, target, { ...select(source, 'parent'), includes: {} });
         expect((await copy(source, target, { ...select(source, 'child'), includes: {} })).warnings).toEqual([]);
      });

      it('refuses the same schema, a read-only destination and rows without their table', async () => {
         const again = createClient({ client: engine.name, uid: 'again', params: await source.client.getDbConfig() } as never) as Client;
         await again.connect();
         try {
            await expect(copy(source, { ...source, client: again })).rejects.toThrow('are the same');
         }
         finally {
            await again.destroy();
         }
         const readOnly = Object.create(target.client, { isReadOnly: { value: true } });
         await expect(copy(source, { ...target, client: readOnly })).rejects.toThrow('read-only');
         await expect(copy(source, target, { tables: [{ table: 'parent', includeStructure: false, includeContent: true }] })).rejects.toThrow('only with its structure');
      });

      if (!['sqlite', 'firebird'].includes(engine.name)) {
         it('creates the new schema, and removes it only while it is empty', async () => {
            await target.client.dropSchema({ database: DST });
            await createTargetSchema(source.client, target.client, SRC, DST);
            expect((await target.client.getStructure(new Set())).map((s: { name: string }) => s.name)).toContain(DST);

            await setup(target, scenario.badTarget);
            await dropEmptySchema(target.client, DST);
            expect(await names(target)).toEqual(['other']);
            await run(target, 'DROP TABLE $other');
            await dropEmptySchema(target.client, DST);
            expect((await target.client.getStructure(new Set())).map((s: { name: string }) => s.name)).not.toContain(DST);
            await target.client.createSchema({ name: DST });
         });
      }

      if (engine.name === 'pg' || engine.name === 'firebird') {
         it('the types and the sequences of the destination are used if they are the same, and refused if they are not', async () => {
            const isPg = engine.name === 'pg';
            const setupShared = isPg
               ? ['CREATE TYPE $mood AS ENUM (\'ok\', \'bad\')', 'CREATE SEQUENCE $parent_id_seq', 'SELECT setval(\'@parent_id_seq\', 50)']
               : ['CREATE DOMAIN D_NAME AS VARCHAR(50)', 'CREATE SEQUENCE SEQ_A', 'SELECT GEN_ID(SEQ_A, 50) FROM RDB$DATABASE'];
            const place = (sql: string) => sql.replace('@', `${target.schema}.`);
            await setup(target, setupShared.map(place));
            expect((await copy(source, target)).error).toBeUndefined();
            const [row] = await run(target, place(isPg ? 'SELECT nextval(\'@parent_id_seq\')::int AS n' : 'SELECT GEN_ID(SEQ_A, 0) AS N FROM RDB$DATABASE'));
            expect(Number(Object.values(row)[0])).toBe(isPg ? 51 : 50); // Never back

            await target.reset();
            await setup(target, [isPg ? 'CREATE TYPE $mood AS ENUM (\'ok\')' : 'CREATE DOMAIN D_NAME AS VARCHAR(20)']);
            await expect(copy(source, target)).rejects.toThrow(/is different from the one of the source/);
         });
      }

      if (engine.name === 'duckdb') {
         it('a sequence used by a table that is not replaced stops the copy before anything is written', async () => {
            await setup(target, ['CREATE SEQUENCE $child_seq', `CREATE TABLE $mine (id INTEGER DEFAULT nextval('${DST}.child_seq'))`]);
            const { conflicts } = await copy(source, target);
            expect(conflicts.map(conflictKey)).toEqual(['sequence child_seq']);
            await expect(copy(source, target, { replace: ['sequence child_seq'] })).rejects.toThrow('used by its table "mine"');
            // Not among the tables of the copy: not a conflict
            expect((await copy(source, target, { ...select(source, 'parent'), includes: {} })).type).toBe('end');
         });
      }

      if (engine.name === 'mssql') {
         it('tells which code still names the source schema', async () => {
            await run(source, `CREATE VIEW $named AS SELECT id FROM ${SRC}.child`);
            const result = await copy(source, target);
            await run(source, 'DROP VIEW $named');
            expect(result.error).toBeUndefined();
            expect(result.warnings).toEqual([{ code: 'schemaInCode', name: 'named', schema: SRC }]);
         });

         describe('indexes with statements of their own', () => {
            const indexes = async (place: Place) => (await run(place, `
               SELECT i.name, i.type_desc AS type, i.is_unique AS isUnique FROM sys.indexes i
               WHERE i.object_id = OBJECT_ID('${place.schema}.docs') AND i.is_primary_key = 0 ORDER BY i.name`)) as { name: string }[];

            beforeAll(() => setup(source, [
               'CREATE TABLE $docs (id int PRIMARY KEY, body xml, code int, place geometry)',
               'CREATE UNIQUE INDEX ix_code ON $docs (code)',
               'CREATE PRIMARY XML INDEX ix_xml ON $docs (body)',
               'CREATE XML INDEX ix_path ON $docs (body) USING XML INDEX ix_xml FOR PATH',
               'CREATE SPATIAL INDEX ix_place ON $docs (place) WITH (BOUNDING_BOX = (0, 0, 10, 10))',
               'INSERT INTO $docs (id, body, code) VALUES (1, \'<a>1</a>\', 5)'
            ]));
            afterAll(async () => {
               await run(source, 'DROP TABLE $docs');
            });

            it('copies the XML ones, and tells the ones left out', async () => {
               const result = await copy(source, target, { ...select(source, 'docs'), includes: {} });
               expect(result).toEqual({ type: 'end', error: undefined, warnings: [{ code: 'indexSkipped', table: 'docs', index: 'ix_place', type: 'SPATIAL' }] });
               expect(await indexes(target)).toEqual((await indexes(source)).filter(({ name }) => name !== 'ix_place'));
               expect(await run(target, 'SELECT id, CAST(body AS nvarchar(50)) AS body FROM $docs')).toEqual([{ id: 1, body: '<a>1</a>' }]);
            });

            it('a table whose index fails is removed too', async () => {
               const { SqlExporter } = await import('../../src/main/libs/exporters/sql/SqlExporter');
               const original = SqlExporter.prototype.writeString;
               SqlExporter.prototype.writeString = function (this: Client, data: string) {
                  return original.call(this, data.replace('PRIMARY XML INDEX', 'PRIMARY XML IT_MISSING'));
               };
               try {
                  const result = await copy(source, target, { ...select(source, 'docs'), includes: {} });
                  expect(result.type).toBe('error');
               }
               finally {
                  SqlExporter.prototype.writeString = original;
               }
               expect(await names(target)).toEqual([]);
            });
         });
      }

      if (engine.name === 'pg') {
         describe('partitions and inheritance', () => {
            const tables = ['ev', 'ev_old', 'ev_new', 'ev_new_a', 'ev_new_b', 'base', 'derived'];
            /** Partitions with their bounds, parents, indexes, constraints and triggers of the tables of a schema */
            const shape = async (place: Place) => {
               const of = `FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = '${place.schema}'`;
               const withoutSchema = (rows: Client[]) => JSON.parse(JSON.stringify(rows).replaceAll(`${place.schema}.`, ''));
               return withoutSchema([
                  ...await run(place, `SELECT c.relname, pg_get_partkeydef(c.oid) AS key, pg_get_expr(c.relpartbound, c.oid) AS bound, p.relname AS parent
                     ${of} LEFT JOIN pg_inherits i ON i.inhrelid = c.oid LEFT JOIN pg_class p ON p.oid = i.inhparent WHERE c.relkind IN ('r', 'p') ORDER BY 1`),
                  ...await run(place, `SELECT c.relname, x.relname AS index, i.indisvalid, (SELECT count(*)::int FROM pg_inherits h WHERE h.inhrelid = x.oid) AS inherited
                     ${of} JOIN pg_index i ON i.indrelid = c.oid JOIN pg_class x ON x.oid = i.indexrelid WHERE c.relkind IN ('r', 'p') ORDER BY 1, 2`),
                  ...await run(place, `SELECT c.relname, pg_get_constraintdef(k.oid) AS def ${of} JOIN pg_constraint k ON k.conrelid = c.oid ORDER BY 1, 2`),
                  ...await run(place, `SELECT c.relname, t.tgname ${of} JOIN pg_trigger t ON t.tgrelid = c.oid AND NOT t.tgisinternal ORDER BY 1, 2`)
               ]);
            };
            const count = async (place: Place, table: string) => (await run(place, `SELECT count(*)::int AS n FROM $${table}`))[0].n;

            beforeAll(() => setup(source, [
               'CREATE TABLE $ev (id int NOT NULL, at date NOT NULL, kind text NOT NULL DEFAULT \'a\', parent_id int REFERENCES $parent (id), CHECK (id > 0), PRIMARY KEY (id, at, kind)) PARTITION BY RANGE (at)',
               'CREATE TABLE $ev_old PARTITION OF $ev FOR VALUES FROM (MINVALUE) TO (\'2020-01-01\')',
               'CREATE TABLE $ev_new PARTITION OF $ev DEFAULT PARTITION BY LIST (kind)',
               'CREATE TABLE $ev_new_a PARTITION OF $ev_new FOR VALUES IN (\'a\')',
               'CREATE TABLE $ev_new_b PARTITION OF $ev_new DEFAULT',
               'CREATE INDEX "ix ON ONLY parent" ON $ev (parent_id)',
               'CREATE INDEX ix_own ON $ev_old (kind)',
               'CREATE FUNCTION $ev_trf () RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$',
               'CREATE TRIGGER ev_tr AFTER INSERT ON $ev FOR EACH ROW EXECUTE PROCEDURE $ev_trf()',
               'INSERT INTO $ev VALUES (1, \'2019-01-01\', \'a\', 1), (2, \'2021-01-01\', \'a\', 2), (3, \'2021-01-01\', \'z\', NULL)',
               'CREATE TABLE $base (id int CHECK (id > 0), name text)',
               'CREATE TABLE $derived (extra int) INHERITS ($base)',
               'INSERT INTO $base VALUES (1, \'b\')',
               'INSERT INTO $derived VALUES (2, \'d\', 3)'
            ]));
            afterAll(() => setup(source, ['DROP TABLE $ev', 'DROP FUNCTION $ev_trf', 'DROP TABLE $base CASCADE']));

            it('are the same in the destination, with their rows', async () => {
               const result = await copy(source, target);
               expect(result).toEqual({ type: 'end', error: undefined, warnings: [] });
               expect(await shape(target)).toEqual(await shape(source));
               for (const table of tables) expect(await count(target, table), table).toBe(await count(source, table));
               expect(await count(target, 'ev')).toBe(3);

               // Again, over the ones of before
               const { conflicts } = await copy(source, target);
               expect(await copy(source, target, { replace: conflicts.map(conflictKey) })).toEqual({ type: 'end', error: undefined, warnings: [] });
               expect(await shape(target)).toEqual(await shape(source));
               expect(await count(target, 'ev')).toBe(3);
            });

            it('tells what is missing when only some of them are copied', async () => {
               const parent = await copy(source, target, { ...select(source, 'parent', 'ev', 'ev_old'), includes: {} });
               expect(parent).toEqual({ type: 'end', error: undefined, warnings: [{ code: 'partitionMissing', table: 'ev', partition: 'ev_new' }] });
               expect(await count(target, 'ev')).toBe(1);

               await target.reset();
               const partition = await copy(source, target, { ...select(source, 'parent', 'ev_old'), includes: {} });
               expect(partition).toEqual({ type: 'end', error: undefined, warnings: [{ code: 'partitionDetached', table: 'ev', partition: 'ev_old' }] });
               expect(await count(target, 'ev_old')).toBe(1);
               const keys = await run(target, `SELECT contype::text AS type FROM pg_constraint WHERE conrelid = '${DST}.ev_old'::regclass AND contype IN ('p', 'c', 'f') ORDER BY 1`);
               expect(keys.map((k: { type: string }) => k.type)).toEqual(['c', 'f', 'p']);
            });
         });
      }
   });
}

// Only when both are asked for (all of them by default)
const engines = getTestEngines();
const mySql = engines.find(({ name }) => name === 'mysql');
const mariaDb = engines.find(({ name }) => name === 'maria');

describe.runIf(mySql && mariaDb)('copy between MySQL and MariaDB', () => {
   it.each(['from MySQL to MariaDB', 'from MariaDB to MySQL'])('%s, written for the other server', async direction => {
      const [first, second] = direction.startsWith('from MySQL') ? [mySql, mariaDb] : [mariaDb, mySql];
      const source = await openPlace(first, 'it_copy_cross_src');
      const target = await openPlace(second, 'it_copy_cross_dst');
      const run = async ({ client, schema }: Place, sql: string) => (await client.raw(sql.replace(/\$(?=[a-z])/g, `\`${schema}\`.`), { split: false })).rows;
      try {
         await source.reset();
         await target.reset();
         for (const sql of mysql.setup) await run(source, sql);
         expect(await copy(source, target)).toEqual({ type: 'end', error: undefined, warnings: [] });
         for (const sql of [mysql.rows, ...mysql.uses]) expect(await run(target, sql), sql).toEqual(await run(source, sql));
      }
      finally {
         await source.close();
         await target.close();
      }
   });
});
