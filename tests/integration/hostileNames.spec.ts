/**
 * Object names crafted to break out of quotes: an untrusted database file or a shared server can contain them,
 * and reading the structure must never run the statements they carry (canary table `pwned`).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EngineName, getTestEngines } from './helpers/engines';

interface EngineSetup {
   /** Breaks out of a string literal: 'name' */
   lit: string;
   /** Breaks out of a quoted identifier */
   ident: string;
   q: (name: string) => string;
   createTable: (table: string) => string;
   createChild: (child: string, parent: string) => string;
   /** Trigger name, quoted table reference */
   createTrigger: (trigger: string, table: string, schema: string) => string;
   /** Trigger name as listed in the structure and passed to the client */
   triggerId?: (table: string, trigger: string) => string;
   /** Statements run once before the objects are created */
   prepare?: string[];
   pwned: (schema: string) => string;
   /** What the names create, when not the table `pwned` */
   canary?: string;
   textType: string;
   /** No DROP ... IF EXISTS: errors of missing objects are ignored */
   noIfExists?: boolean;
   /** Tables are not qualified by schema */
   noSchemaRef?: boolean;
}

const setups: Partial<Record<EngineName, EngineSetup>> = {
   sqlite: {
      lit: 'lit\'); CREATE TABLE pwned(a); --',
      ident: 'ident"; CREATE TABLE pwned(a); --',
      q: name => `"${name.replaceAll('"', '""')}"`,
      createTable: table => `CREATE TABLE ${table} (id INTEGER PRIMARY KEY, v TEXT)`,
      // "REFERENCES parent" without columns: the client reads the parent's primary key
      createChild: (child, parent) => `CREATE TABLE ${child} (pid INTEGER REFERENCES ${parent})`,
      createTrigger: (trigger, table) => `CREATE TRIGGER "${trigger.replaceAll('"', '""')}" AFTER INSERT ON ${table} BEGIN SELECT 1; END`,
      pwned: () => 'SELECT name FROM sqlite_master WHERE name = \'pwned\'',
      textType: 'TEXT'
   },
   mysql: {
      lit: 'lit\'; CREATE TABLE pwned (a INT); -- x',
      ident: 'ident`; CREATE TABLE pwned (a INT); -- x',
      q: name => `\`${name.replaceAll('`', '``')}\``,
      createTable: table => `CREATE TABLE ${table} (id INT PRIMARY KEY, v VARCHAR(10))`,
      createChild: (child, parent) => `CREATE TABLE ${child} (pid INT, FOREIGN KEY (pid) REFERENCES ${parent} (id))`,
      createTrigger: (trigger, table, schema) => `CREATE TRIGGER \`${schema}\`.\`${trigger.replaceAll('`', '``')}\` AFTER INSERT ON ${table} FOR EACH ROW SET @a = 1`,
      pwned: schema => `SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${schema}' AND TABLE_NAME = 'pwned'`,
      textType: 'VARCHAR'
   },
   pg: {
      lit: 'lit\'); CREATE TABLE pwned(a int); --',
      ident: 'ident"; CREATE TABLE pwned(a int); --',
      q: name => `"${name.replaceAll('"', '""')}"`,
      createTable: table => `CREATE TABLE ${table} (id INTEGER PRIMARY KEY, v VARCHAR(10))`,
      createChild: (child, parent) => `CREATE TABLE ${child} (pid INTEGER REFERENCES ${parent})`,
      createTrigger: (trigger, table) => `CREATE TRIGGER "${trigger.replaceAll('"', '""')}" AFTER INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION it_hostile_fn()`,
      triggerId: (table, trigger) => `${table}.${trigger}`,
      prepare: ['CREATE OR REPLACE FUNCTION it_hostile_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$'],
      pwned: schema => `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'pwned'`,
      textType: 'VARCHAR'
   },
   firebird: {
      // At most 31 bytes with the suffixes (_child): the limit of Firebird 3
      lit: 'l\';CREATE SEQUENCE PWN;--',
      ident: 'i";CREATE SEQUENCE PWN;--',
      q: name => `"${name.replaceAll('"', '""')}"`,
      createTable: table => `CREATE TABLE ${table} ("id" INTEGER NOT NULL PRIMARY KEY, "v" VARCHAR(10))`,
      createChild: (child, parent) => `CREATE TABLE ${child} ("pid" INTEGER REFERENCES ${parent})`,
      createTrigger: (trigger, table) => `CREATE TRIGGER "${trigger.replaceAll('"', '""')}" FOR ${table} AFTER INSERT AS BEGIN END`,
      pwned: () => 'SELECT RDB$GENERATOR_NAME AS name FROM RDB$GENERATORS WHERE RDB$GENERATOR_NAME = \'PWN\'',
      canary: 'SEQUENCE PWN',
      textType: 'VARCHAR',
      noIfExists: true,
      noSchemaRef: true
   },
   duckdb: {
      lit: 'lit\'); CREATE TABLE pwned(a int); --',
      ident: 'ident"; CREATE TABLE pwned(a int); --',
      q: name => `"${name.replaceAll('"', '""')}"`,
      createTable: table => `CREATE TABLE ${table} (id INTEGER PRIMARY KEY, v VARCHAR)`,
      createChild: (child, parent) => `CREATE TABLE ${child} (pid INTEGER REFERENCES ${parent} (id))`,
      createTrigger: (trigger, table) => `CREATE TRIGGER "${trigger.replaceAll('"', '""')}" AFTER INSERT ON ${table} FOR EACH STATEMENT DELETE FROM it_hostile_log`,
      triggerId: (table, trigger) => `${table}.${trigger}`,
      prepare: ['CREATE TABLE IF NOT EXISTS it_hostile_log (a INTEGER)'], // A trigger can't write its table
      pwned: schema => `SELECT table_name AS name FROM duckdb_tables() WHERE schema_name = '${schema}' AND table_name = 'pwned'`,
      textType: 'VARCHAR'
   }
};
setups.maria = setups.mysql;

for (const engine of getTestEngines().filter(e => setups[e.name])) {
   const setup = setups[engine.name];
   const { q } = setup;

   describe.sequential(`${engine.name} hostile object names`, () => {
      const { schema } = engine;
      const ref = (name: string) => engine.name === 'sqlite' || setup.noSchemaRef ? q(name) : `${q(schema)}.${q(name)}`;
      const drop = (kind: string, name: string) => setup.noIfExists
         ? run(`DROP ${kind} ${ref(name)}`).catch((): null => null)
         : run(`DROP ${kind} IF EXISTS ${ref(name)}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;

      const run = async (sql: string) => client.raw(sql, { split: false });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const structure = async (): Promise<any> => {
         const dbs = await client.getStructure(new Set([schema]));
         return dbs.find((s: { name: string }) => s.name === schema) ?? dbs[0];
      };

      const dropPwned = async () => {
         if (setup.noIfExists) await run(`DROP ${setup.canary ?? 'TABLE pwned'}`).catch((): null => null);
         else await run(`DROP TABLE IF EXISTS ${ref('pwned')}`);
      };

      const dropAll = async () => {
         for (const name of [setup.lit, setup.ident]) {
            await drop('VIEW', `${name}_view`);
            await drop('TABLE', `${name}_child`);
            await drop('TABLE', `${name}_copy`);
            await drop('TABLE', name);
         }
         await dropPwned();
      };

      /** Fails if a statement carried by a name ran, then removes its trace for the next test */
      const expectNoInjection = async () => {
         const { rows } = await run(setup.pwned(schema));
         await dropPwned();
         expect(rows).toEqual([]);
      };

      beforeAll(async () => {
         client = await engine.connect();
         await dropAll();
         for (const sql of setup.prepare ?? [])
            await run(sql);
         for (const name of [setup.lit, setup.ident]) {
            await run(setup.createTable(ref(name)));
            await run(`CREATE INDEX ${q(`${name}_idx`)} ON ${ref(name)} (${q('v')})`);
            await run(`CREATE VIEW ${ref(`${name}_view`)} AS SELECT ${q('id')} FROM ${ref(name)}`);
            await run(setup.createTrigger(`${name}_trg`, ref(name), schema));
            await run(setup.createChild(ref(`${name}_child`), ref(name)));
         }
      });

      afterAll(async () => {
         if (client) {
            await dropAll().catch((): null => null);
            await client.destroy();
            engine.cleanup?.();
         }
      });

      for (const name of ['lit', 'ident'] as const) {
         describe(setup[name], () => {
            const table = setup[name];
            const trigger = setup.triggerId ? setup.triggerId(table, `${table}_trg`) : `${table}_trg`;

            it('lists the structure', async () => {
               const db = await structure();
               expect(db.tables.map((t: { name: string }) => t.name)).toContain(table);
               expect(db.triggers.map((t: { name: string }) => t.name)).toContain(trigger);
               await expectNoInjection();
            });

            it('reads columns, count, indexes, foreign keys and DDL', async () => {
               const columns = await client.getTableColumns({ schema, table });
               expect(columns.map((c: { name: string }) => c.name)).toEqual(['id', 'v']);

               expect(await client.getTableApproximateCount({ schema, table })).toBe(0);

               const indexes = await client.getTableIndexes({ schema, table });
               expect(indexes.filter((i: { type: string }) => i.type === 'PRIMARY')).toHaveLength(1);
               expect(indexes.filter((i: { type: string }) => i.type !== 'PRIMARY').map((i: { name: string }) => i.name)).toEqual([`${table}_idx`]);

               if (engine.customizations.tableDdl) {
                  const ddl: string = await client.getTableDll({ schema, table });
                  if (engine.name === 'sqlite')
                     expect(ddl).toBe(`CREATE TABLE ${q(table)} (id INTEGER PRIMARY KEY, v TEXT);\nCREATE INDEX ${q(`${table}_idx`)} ON ${q(table)} (${q('v')});`);
                  else
                     expect(ddl).toContain(q(table));
               }

               const [key] = await client.getKeyUsage({ schema, table: `${table}_child` });
               expect(key).toMatchObject({ refTable: table, refField: 'id' });
               await expectNoInjection();
            });

            it('reads the view and the trigger', async () => {
               expect((await client.getViewInformations({ schema, view: `${table}_view` })).sql).toMatch(/SELECT/i);
               expect((await client.getTriggerInformations({ schema, trigger })).table).toBe(table);
               await expectNoInjection();
            });

            it('duplicates, truncates and alters the table', async () => {
               if (engine.customizations.tableDuplicate) {
                  await client.duplicateTable({ schema, table });
                  await client.truncateTable({ schema, table: `${table}_copy` });
                  await client.dropTable({ schema, table: `${table}_copy` });
               }
               else
                  await client.truncateTable({ schema, table });

               const fields = await client.getTableColumns({ schema, table });
               const added = { name: 'extra', type: setup.textType, charLength: 10, nullable: true, default: null as null, order: 3, comment: 'it\'s; DROP TABLE x; --' };
               const noChanges = { additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] };
               await client.alterTable({
                  schema,
                  table,
                  additions: [added],
                  changes: [],
                  deletions: [],
                  tableStructure: {
                     name: table,
                     fields: [...fields, added],
                     foreigns: [],
                     indexes: [
                        { name: 'PRIMARY', type: 'PRIMARY', fields: ['id'] },
                        { name: `${table}_idx`, type: 'INDEX', fields: ['v'] }
                     ]
                  },
                  indexChanges: noChanges,
                  foreignChanges: noChanges,
                  checkChanges: noChanges,
                  options: {}
               });

               expect((await client.getTableColumns({ schema, table })).map((c: { name: string }) => c.name)).toEqual(['id', 'v', 'extra']);
               const db = await structure();
               expect(db.triggers.map((t: { name: string }) => t.name)).toContain(trigger);
               await expectNoInjection();
            });

            it('drops the trigger, the view and the table', async () => {
               await client.dropTrigger({ schema, trigger });
               await client.dropView({ schema, view: `${table}_view` });
               await client.dropTable({ schema, table: `${table}_child` });
               await client.dropTable({ schema, table });

               const db = await structure();
               expect(db.tables.map((t: { name: string }) => t.name)).not.toContain(table);
               await expectNoInjection();
            });
         });
      }
   });
}
