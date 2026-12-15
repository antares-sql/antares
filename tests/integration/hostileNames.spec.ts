/**
 * Object names crafted to break out of quotes: an untrusted database file can contain them, and
 * reading its structure must never run the statements they carry (canary table `pwned`).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

/** Breaks out of a string literal: 'name' */
const LIT = 'lit\'); CREATE TABLE pwned(a); --';
/** Breaks out of a quoted identifier: "name" */
const IDENT = 'ident"; CREATE TABLE pwned(a); --';

const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

for (const engine of getTestEngines().filter(e => e.name === 'sqlite')) {
   describe.sequential(`${engine.name} hostile object names`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;

      const setup = async (sql: string) => client.raw(sql, { split: false });

      const expectNoInjection = async () => {
         const { rows } = await client.raw('SELECT name FROM sqlite_master WHERE name = \'pwned\'', { split: false });
         expect(rows).toEqual([]);
      };

      beforeAll(async () => {
         client = await engine.connect();
         for (const name of [LIT, IDENT]) {
            await setup(`CREATE TABLE ${q(name)} (id INTEGER PRIMARY KEY, v TEXT)`);
            await setup(`CREATE INDEX ${q(`${name}_idx`)} ON ${q(name)} (v)`);
            await setup(`CREATE VIEW ${q(`${name}_view`)} AS SELECT id FROM ${q(name)}`);
            await setup(`CREATE TRIGGER ${q(`${name}_trg`)} AFTER INSERT ON ${q(name)} BEGIN SELECT 1; END`);
            // "REFERENCES parent" without columns: the client reads the parent's primary key
            await setup(`CREATE TABLE ${q(`${name}_child`)} (pid INTEGER REFERENCES ${q(name)})`);
         }
      });

      afterAll(async () => {
         if (client) {
            client.destroy();
            engine.cleanup?.();
         }
      });

      for (const name of [LIT, IDENT]) {
         describe(name, () => {
            it('lists the structure', async () => {
               const [db] = await client.getStructure(new Set([schema]));
               expect(db.tables.map((t: { name: string }) => t.name)).toContain(name);
               expect(db.triggers.map((t: { name: string }) => t.name)).toContain(`${name}_trg`);
               await expectNoInjection();
            });

            it('reads columns, count, indexes and foreign keys', async () => {
               const columns = await client.getTableColumns({ schema, table: name });
               expect(columns.map((c: { name: string }) => c.name)).toEqual(['id', 'v']);

               expect(await client.getTableApproximateCount({ schema, table: name })).toBe(0);

               const indexes = await client.getTableIndexes({ schema, table: name });
               expect(indexes.map((i: { name: string }) => i.name)).toEqual(['PRIMARY', `${name}_idx`]);

               const ddl: string = await client.getTableDll({ schema, table: name });
               expect(ddl).toBe(`CREATE TABLE ${q(name)} (id INTEGER PRIMARY KEY, v TEXT);\nCREATE INDEX ${q(`${name}_idx`)} ON ${q(name)} (v);`);

               const [key] = await client.getKeyUsage({ schema, table: `${name}_child` });
               expect(key).toMatchObject({ refTable: name, refField: 'id' });
               await expectNoInjection();
            });

            it('reads the view and the trigger', async () => {
               expect((await client.getViewInformations({ schema, view: `${name}_view` })).sql).toMatch(/SELECT id FROM/);
               expect((await client.getTriggerInformations({ schema, trigger: `${name}_trg` })).table).toBe(name);
               await expectNoInjection();
            });

            it('duplicates, truncates and alters the table', async () => {
               await client.duplicateTable({ schema, table: name });
               await client.truncateTable({ schema, table: `${name}_copy` });
               await client.dropTable({ schema, table: `${name}_copy` });

               const fields = await client.getTableColumns({ schema, table: name });
               const added = { name: 'extra', type: 'TEXT', nullable: true, default: null as null, order: 3 };
               const noChanges = { additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] };
               await client.alterTable({
                  schema,
                  table: name,
                  additions: [added],
                  changes: [],
                  deletions: [],
                  tableStructure: {
                     name,
                     fields: [...fields, added],
                     foreigns: [],
                     indexes: [
                        { name: 'PRIMARY', type: 'PRIMARY', fields: ['id'] },
                        { name: `${name}_idx`, type: 'INDEX', fields: ['v'] }
                     ]
                  },
                  indexChanges: noChanges,
                  foreignChanges: noChanges,
                  checkChanges: noChanges,
                  options: {}
               });

               expect((await client.getTableColumns({ schema, table: name })).map((c: { name: string }) => c.name)).toEqual(['id', 'v', 'extra']);
               expect((await client.getStructure(new Set([schema])))[0].triggers.map((t: { name: string }) => t.name)).toContain(`${name}_trg`);
               await expectNoInjection();
            });

            it('drops the trigger, the view and the table', async () => {
               await client.dropTrigger({ schema, trigger: `${name}_trg` });
               await client.dropView({ schema, view: `${name}_view` });
               await client.dropTable({ schema, table: `${name}_child` });
               await client.dropTable({ schema, table: name });

               const [db] = await client.getStructure(new Set([schema]));
               expect(db.tables.map((t: { name: string }) => t.name)).not.toContain(name);
               await expectNoInjection();
            });
         });
      }
   });
}
