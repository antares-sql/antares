/**
 * Schema of the SQL dumps: without `includeSchema` a dump goes in the schema chosen at import and never
 * touches the source one (also with DROP statements), with it the dump creates its schema and uses it.
 */
import { ExportOptions } from 'common/interfaces/exporter';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readScriptSchemas } from '../../src/main/libs/importers/readScriptSchemas';
import { FILE_SCHEMAS, importDestination } from '../../src/renderer/libs/importTarget';
import { createClient, getEngine } from '../helpers/loadedEngines';
import { EngineName, getTestEngines } from './helpers/engines';

// Spaces, quotes, upper case
const SRC = 'it Transfer "src" `x`';
const DST = 'it Transfer "dst" `x`';
const OTHER = 'it_transfer_other';

const file = path.join(os.tmpdir(), `antares-it-transfer-schema-${process.pid}.sql`);
afterAll(() => fs.rmSync(file, { force: true }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = any;

const run = (emitter: Client) => new Promise<void>((resolve, reject) => {
   emitter.once('end', () => resolve());
   emitter.once('error', reject);
   emitter.run().catch((): null => null);
});

const dump = async (client: Client, name: EngineName, schema: string, options: Partial<ExportOptions> = {}, only?: string[]) => {
   const structure = await client.getStructure(new Set([schema]));
   const tables = structure.find((s: { name: string }) => s.name === schema).tables
      .filter((t: { type: string; name: string }) => t.type === 'table' && (!only || only.includes(t.name)))
      .map((t: { name: string }) => ({ table: t.name, includeStructure: true, includeContent: true, includeDropStatement: true }));
   await run(getEngine(name).createExporter(client, tables, {
      schema,
      tables,
      includes: { functions: true, views: true, triggers: true, routines: true },
      outputFormat: 'sql',
      outputFile: file,
      sqlInsertAfter: 100,
      sqlInsertDivider: 'rows',
      ...options
   }));
   return fs.readFileSync(file, 'utf8');
};

/**
 * Import with a client configured like the import worker does, and the options of the import window: returns the query
 * errors. `schema`: the one chosen, FILE_SCHEMAS for the one in the file
 */
const load = async (client: Client, name: EngineName, chosen: string) => {
   const structure = await client.getStructure(new Set());
   const options = importDestination(structure, true, chosen, chosen, await readScriptSchemas(client, name, file));
   const { schema } = options;
   const importClient = createClient({ client: name, params: { ...await client.getDbConfig(), schema }, poolSize: 1 } as never);
   const importer: Client = await getEngine(name).createImporter(importClient, { uid: 'it', type: name, file, ...options });
   const errors: string[] = [];
   importer.on('query-error', (err: { message: string; sql: string }) => errors.push(`${err.message}\n${err.sql.slice(0, 300)}`));
   try {
      await run(importer);
   }
   finally {
      await importClient.destroy();
   }
   return errors;
};

for (const engine of getTestEngines().filter(e => ['mysql', 'maria', 'pg', 'duckdb', 'mssql'].includes(e.name))) {
   describe.sequential(`${engine.name} schema of a dump`, () => {
      const isMySql = engine.name === 'mysql' || engine.name === 'maria';
      const isMssql = engine.name === 'mssql';
      let client: Client;
      const q = (name: string) => client.dialect.quoteIdentifier(name);

      const dropSchema = async (schema: string) => {
         if (isMySql) await client.raw(`DROP DATABASE IF EXISTS ${q(schema)}`);
         else if (!isMssql) await client.raw(`DROP SCHEMA IF EXISTS ${q(schema)} CASCADE`);
         else {
            for (const object of ['TRIGGER orders_trg', 'VIEW totals', 'FUNCTION twice', 'TABLE orders', 'TABLE customers'])
               await client.raw(`DROP ${object.replace(' ', ` IF EXISTS ${q(schema)}.`)}`);
            await client.raw(`DROP SCHEMA IF EXISTS ${q(schema)}`);
         }
      };
      const createSchema = (schema: string) => client.raw(`CREATE ${isMySql ? 'DATABASE' : 'SCHEMA'} ${q(schema)}`);
      const rows = async (schema: string) => {
         const read = async (sql: string) => JSON.parse(JSON.stringify((await client.raw(sql)).rows));
         return {
            orders: await read(`SELECT id, customer FROM ${q(schema)}.${q('orders')} ORDER BY id`),
            totals: await read(`SELECT n FROM ${q(schema)}.${q('totals')}`)
         };
      };
      const expected = { orders: [{ id: 1, customer: 7 }, { id: 2, customer: 7 }], totals: [{ n: expect.anything() }] };

      beforeAll(async () => {
         client = await engine.connect({ poolSize: 1 });
         for (const schema of [SRC, DST]) await dropSchema(schema);
         await createSchema(SRC);
         const s = q(SRC);
         for (const sql of [
            `CREATE TABLE ${s}.customers (id INT NOT NULL PRIMARY KEY)`,
            `CREATE TABLE ${s}.orders (id INT NOT NULL PRIMARY KEY, customer INT, CONSTRAINT orders_fk FOREIGN KEY (customer) REFERENCES ${s}.customers (id))`,
            `INSERT INTO ${s}.customers VALUES (7)`,
            `INSERT INTO ${s}.orders VALUES (1, 7), (2, 7)`,
            `CREATE VIEW ${s}.totals AS SELECT COUNT(*) AS n FROM ${s}.orders`,
            ...(isMssql
               ? [
                  `CREATE FUNCTION ${s}.twice (@x INT) RETURNS INT AS BEGIN RETURN @x * 2; END`,
                  `/* it's a trigger */ CREATE   TRIGGER ${s}.orders_trg ON ${s}.orders AFTER INSERT AS BEGIN SET NOCOUNT ON; END`
               ]
               : [])
         ]) await client.raw(sql, { split: false });
      }, 60000);

      afterAll(async () => {
         for (const schema of [SRC, DST]) await dropSchema(schema).catch((): null => null);
         await client.destroy();
         engine.cleanup?.();
      });

      it.skipIf(isMssql)('goes in the schema chosen at import, and does not touch the source one', async () => {
         const sql = await dump(client, engine.name, SRC);
         expect(sql).not.toMatch(/CREATE (SCHEMA|DATABASE)|^USE /m);

         await createSchema(DST);
         expect(await load(client, engine.name, DST)).toEqual([]);
         expect(await rows(DST)).toEqual(expected);

         // Dropped, the destination has no links left with the source, which is as before
         await dropSchema(DST);
         expect(await rows(SRC)).toEqual(expected);
      }, 60000);

      it.runIf(isMssql)('is written with the name chosen at export', async () => {
         await dump(client, engine.name, SRC, { includeSchema: true, targetSchema: DST, outputFormat: 'sql.gz' });
         // Twice: the DROP statements are for the destination too
         expect(await readScriptSchemas(client, engine.name, file)).toMatchObject({ choice: 'fixed', schemas: [DST] });
         for (let i = 0; i < 2; i++) expect(await load(client, engine.name, FILE_SCHEMAS)).toEqual([]);
         expect((await rows(DST)).orders).toEqual(expected.orders);
         expect((await client.raw(`SELECT ${q(DST)}.twice(2) AS r`)).rows).toEqual([{ r: 4 }]);
         expect((await client.raw(`SELECT name FROM sys.triggers WHERE parent_id = OBJECT_ID(${client.dialect.quoteString(`${q(DST)}.orders`)})`)).rows).toEqual([{ name: 'orders_trg' }]);
         const { rows: keys } = await client.raw(`SELECT SCHEMA_NAME(o.schema_id) AS s FROM sys.foreign_keys f JOIN sys.objects o ON o.object_id = f.referenced_object_id WHERE f.schema_id = SCHEMA_ID(${client.dialect.quoteString(DST)})`);
         expect(keys).toEqual([{ s: DST }]);
         expect(await rows(SRC)).toEqual(expected);
         await dropSchema(DST);

         expect(await dump(client, engine.name, SRC, { includeSchema: false })).not.toContain('CREATE SCHEMA');
      }, 60000);

      it('creates its schema when included', async () => {
         const sql = await dump(client, engine.name, SRC, { includeSchema: true });
         expect(sql).toMatch(/CREATE (SCHEMA|DATABASE)/);
         expect(sql).not.toMatch(/DROP (SCHEMA|DATABASE)/);
         await dropSchema(SRC);

         expect(await load(client, engine.name, FILE_SCHEMAS)).toEqual([]);
         expect(await rows(SRC)).toEqual(expected);
         // Already there
         expect(await load(client, engine.name, FILE_SCHEMAS)).toEqual([]);
         expect(await rows(SRC)).toEqual(expected);
      }, 60000);

      it.skipIf(isMssql)('goes in another schema also when it has its own', async () => {
         await dump(client, engine.name, SRC, { includeSchema: true, outputFormat: 'sql.zip' });
         expect(await readScriptSchemas(client, engine.name, file)).toMatchObject({ choice: 'replaceable', schemas: [SRC], entries: [path.basename(file)] });
         // A row only in the source: replaced by the import if it went there
         await client.raw(`INSERT INTO ${q(SRC)}.${q('orders')} VALUES (3, 7)`);
         await dropSchema(DST);
         await createSchema(DST);
         expect(await load(client, engine.name, DST)).toEqual([]);
         expect(await rows(DST)).toEqual(expected);
         expect((await rows(SRC)).orders).toHaveLength(3);
         await client.raw(`DELETE FROM ${q(SRC)}.${q('orders')} WHERE id = 3`);
      }, 60000);

      it.skipIf(isMssql)('stops before an unexpected schema', async () => {
         const change = engine.name === 'pg' ? `SET search_path = ${q(SRC)};` : `USE ${q(SRC)};`;
         fs.writeFileSync(file, `CREATE TABLE ${q('first')} (id INT);\n-- ${'x'.repeat(1024 * 1024)}\n${change}\nDROP TABLE ${q('orders')};\n`);
         await dropSchema(DST);
         await createSchema(DST);
         await expect(load(client, engine.name, DST)).rejects.toThrow('Import stopped');
         expect(await rows(SRC)).toEqual(expected);
      }, 60000);
   });
}

const pg = getTestEngines().find(e => e.name === 'pg');
describe.runIf(pg).sequential('pg dump of a schema with an extension', () => {
   const DB = 'it_transfer_ext';
   let admin: Client;
   let client: Client;

   beforeAll(async () => {
      admin = await pg.connect({ poolSize: 1 });
      await admin.raw(`DROP DATABASE IF EXISTS ${DB}`);
      await admin.raw(`CREATE DATABASE ${DB}`);
      client = await pg.connect({ poolSize: 1, overrides: { database: DB } });
      for (const sql of [
         'CREATE EXTENSION citext SCHEMA public',
         `CREATE SCHEMA ${OTHER}`,
         `CREATE TABLE ${OTHER}.countries (id int PRIMARY KEY)`,
         `INSERT INTO ${OTHER}.countries VALUES (1)`,
         'SET search_path = public',
         'CREATE TYPE mood AS ENUM (\'sad\', \'happy\')',
         'CREATE DOMAIN email AS citext DEFAULT \'none\'::citext CHECK (VALUE <> \'\'::citext)',
         'CREATE TYPE pair AS (m mood, e email)',
         'CREATE FUNCTION initial() RETURNS mood LANGUAGE sql AS $$ SELECT \'sad\'::mood $$',
         `CREATE TABLE people (id serial PRIMARY KEY, mail email, name citext, m mood DEFAULT 'happy'::mood,
            country int REFERENCES ${OTHER}.countries (id))`,
         'CREATE INDEX people_name ON people (name citext_ops)',
         'INSERT INTO people (mail, name, country) VALUES (\'A@b.c\', \'Ann\', 1)',
         'CREATE TABLE notes (id serial PRIMARY KEY, person int REFERENCES people (id))',
         'CREATE VIEW anns AS SELECT id, name FROM people WHERE name = \'ANN\'::citext',
         'CREATE MATERIALIZED VIEW moods AS SELECT m, count(*) AS n FROM people GROUP BY m',
         'CREATE FUNCTION add_mood(n int, m mood) RETURNS int LANGUAGE sql AS $$ SELECT n + 1 $$',
         'CREATE FUNCTION add_mood(n int, m text) RETURNS int LANGUAGE sql AS $$ SELECT n + 1 $$',
         'CREATE AGGREGATE count_moods(mood) (SFUNC = add_mood, STYPE = int, INITCOND = \'0\')',
         'CREATE FUNCTION trg() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$',
         'CREATE TRIGGER people_trg BEFORE INSERT ON people FOR EACH ROW EXECUTE FUNCTION trg()',
         'ALTER TABLE people ENABLE ROW LEVEL SECURITY',
         'CREATE POLICY own ON people USING (name = \'ANN\'::citext AND EXISTS (SELECT 1 FROM notes WHERE person = people.id))'
      ]) await client.raw(sql, { split: false });
   }, 60000);

   afterAll(async () => {
      await client?.destroy();
      await admin.raw(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`).catch(() => admin.raw(`DROP DATABASE IF EXISTS ${DB}`)).catch((): null => null);
      await admin.destroy();
   });

   const people = async (schema: string) => (await client.raw(`SELECT id, mail::text, name::text, m::text FROM ${schema}.people ORDER BY id`)).rows;

   it('goes in another schema, with the types of the extension', async () => {
      await dump(client, 'pg', 'public');
      await client.raw('CREATE SCHEMA copy');
      expect(await load(client, 'pg', 'copy')).toEqual([]);

      const expected = [{ id: 1, mail: 'A@b.c', name: 'Ann', m: 'happy' }];
      expect(await people('copy')).toEqual(expected);
      expect((await client.raw('SELECT name::text FROM copy.anns')).rows).toEqual([{ name: 'Ann' }]);
      expect((await client.raw('SELECT copy.count_moods(m) AS n FROM copy.people')).rows).toEqual([{ n: 1 }]);

      // Nothing depends on the source, neither through types, defaults, functions or keys
      const { rows: indexes } = await client.raw('SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = \'copy\' AND indexname = \'people_name\'');
      expect(indexes).toEqual([{ n: 1 }]);
      const { rows: references } = await client.raw('SELECT DISTINCT confrelid::regclass::text AS t FROM pg_constraint WHERE contype = \'f\' AND connamespace = \'copy\'::regnamespace ORDER BY 1');
      expect(references).toEqual([{ t: 'copy.people' }, { t: `${OTHER}.countries` }]);
      const { rows: policies } = await client.raw(`SELECT DISTINCT d.refobjid::regclass::text AS t FROM pg_depend d JOIN pg_policy p ON p.oid = d.objid
         WHERE d.classid = 'pg_policy'::regclass AND d.refclassid = 'pg_class'::regclass AND p.polrelid = 'copy.people'::regclass ORDER BY 1`);
      expect(policies).toEqual([{ t: 'copy.notes' }, { t: 'copy.people' }]);
      expect(await people('public')).toEqual(expected);
      expect((await client.raw('SELECT count(*)::int AS n FROM public.anns')).rows).toEqual([{ n: 1 }]);
   }, 60000);

   it('never writes in the source schema, also when a table can\'t be created', async () => {
      await dump(client, 'pg', 'public');
      // The type of a column is missing: neither CREATE TABLE nor its INSERT can work in the destination
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/("name") citext/, '$1 missing_type'));
      await client.raw('DROP SCHEMA copy CASCADE');
      await client.raw('CREATE SCHEMA copy');
      expect((await load(client, 'pg', 'copy')).length).toBeGreaterThan(0);

      expect(await people('public')).toHaveLength(1);
      expect((await client.raw('SELECT count(*)::int AS n FROM public.anns')).rows).toEqual([{ n: 1 }]);
   }, 60000);
});
