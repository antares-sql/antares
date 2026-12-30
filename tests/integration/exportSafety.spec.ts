/**
 * An export that stops can't leave a dump that looks whole, nor lose the one that was there: errors, lost connections,
 * tables that don't exist anymore.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { BaseExporter } from '../../src/main/libs/exporters/BaseExporter';
import { createClient, getEngine } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-export-safety-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Error of the export, undefined if it completed */
const run = async (exporter: Pick<BaseExporter, 'on' | 'run'>) => {
   let error: unknown;
   exporter.on('error', err => {
      error ??= err;
   });
   await exporter.run().catch((): null => null);
   return error === undefined ? undefined : String(error);
};

describe.each(['sql', 'sql.gz', 'sql.zip'])('output file (%s)', outputFormat => {
   const options = (outputFile: string) => ({ outputFile, outputFormat }) as never;
   const at = (name: string) => path.join(dir, `${outputFormat}-${name}`);
   const left = (file: string) => fs.readdirSync(dir).filter(name => name.startsWith(path.basename(file)) && name !== path.basename(file));

   class Failing extends BaseExporter {
      async dump () {
         await this.writeString('x'.repeat(200000));
         throw new Error('lost');
      }
   }
   class Whole extends BaseExporter {
      async dump () {
         await this.writeString('SELECT 1;');
      }
   }

   it('a failed export keeps the old file, and leaves nothing of the new one', async () => {
      const [old, missing] = [at('old'), at('missing')];
      fs.writeFileSync(old, 'the last good dump');
      for (const file of [old, missing]) {
         expect(await run(new Failing([], options(file)))).toContain('lost');
         expect(left(file)).toEqual([]);
      }
      expect(fs.readFileSync(old, 'utf8')).toBe('the last good dump');
      expect(fs.existsSync(missing)).toBe(false);
   });

   it('a cancelled export keeps the old file', async () => {
      const file = at('cancelled');
      fs.writeFileSync(file, 'the last good dump');
      const exporter = new Whole([], options(file));
      exporter.on('start', () => exporter.cancel());
      expect(await run(exporter)).toBeUndefined();
      expect(fs.readFileSync(file, 'utf8')).toBe('the last good dump');
      expect(left(file)).toEqual([]);
   });

   it('a complete export takes its place', async () => {
      const file = at('whole');
      fs.writeFileSync(file, 'old');
      expect(await run(new Whole([], options(file)))).toBeUndefined();
      expect(fs.readFileSync(file, 'latin1')).not.toBe('old');
      expect(left(file)).toEqual([]);
   });

   it('never takes the place of a file created in the meantime', async () => {
      const file = at('meantime');
      const exporter = new Whole([], options(file));
      exporter.on('start', () => fs.writeFileSync(file, 'of another program'));
      expect(await run(exporter)).toContain('created by something else');
      expect(fs.readFileSync(file, 'utf8')).toBe('of another program');
      expect(left(file)).toEqual([]);
   });
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} export that can't be completed`, () => {
      let place: Place;
      const file = path.join(dir, `${engine.name}.sql`);
      const q = (name: string) => place.client.dialect.quoteIdentifier(name);
      const ref = (table: string) => ['sqlite', 'firebird'].includes(engine.name) ? q(table) : `${q(place.schema)}.${q(table)}`;

      beforeAll(async () => {
         place = await openPlace(engine, `it_export_${engine.name}`);
         await place.reset();
      });
      afterEach(() => fs.rmSync(file, { force: true }));
      afterAll(async () => await place?.close());

      const createExporter = (table: string, client = place.client) => {
         const tables = [{ table, includeStructure: true, includeContent: true, includeDropStatement: true }];
         return getEngine(engine.name).createExporter(client, tables, {
            schema: place.schema, tables, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes'
         });
      };

      /** Runs the dump on the same schema. Answers with the errors */
      const load = async (text = fs.readFileSync(file, 'utf8')) => {
         fs.writeFileSync(file, text);
         const client = createClient({ client: engine.name, params: { ...await place.client.getDbConfig(), schema: place.schema }, poolSize: 1 } as never);
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const importer: any = await getEngine(engine.name).createImporter(client as never, { uid: 'x', destination: 'file', schema: place.schema, type: engine.name, file } as never);
         const errors: string[] = [];
         importer.on('query-error', (error: Error) => errors.push(error.message));
         importer.on('error', (error: unknown) => errors.push(String(error)));
         await importer.run().catch((): null => null);
         await client.destroy();
         return errors;
      };

      it('refuses a table that is not there anymore: the dump would only drop it', async () => {
         expect(await run(createExporter('gone') as never)).toBeTruthy();
         expect(fs.existsSync(file)).toBe(false);
      });

      it('a line break in a name does not end the comment it is in', async () => {
         const name = 'x\rDROP TABLE victim; --';
         await place.client.raw(`CREATE TABLE ${ref('victim')} (${q('id')} INTEGER)`);
         await place.client.raw(`CREATE TABLE ${ref(name)} (${q('id')} INTEGER)`, { split: false });
         expect(await run(createExporter(name) as never)).toBeUndefined();
         expect(await load()).toEqual([]);
         const tables = (await place.client.getStructure(new Set([place.schema]))).find((schema: { name: string }) => schema.name === place.schema).tables;
         expect(tables.map((table: { name: string }) => table.name).sort()).toEqual(['victim', name]);
         for (const table of ['victim', name]) await place.client.raw(`DROP TABLE ${ref(table)}`, { split: false });
      });

      it('a text comes back with all its characters, and the rows next to it', async () => {
         const nul = { sqlite: 'char(0)', duckdb: 'chr(0)', mysql: 'CHAR(0)', maria: 'CHAR(0)', mssql: 'NCHAR(0)', firebird: 'ASCII_CHAR(0)', pg: '' }[engine.name];
         if (!nul) return; // PostgreSQL has no text with this character
         const text = ['mysql', 'maria', 'mssql'].includes(engine.name) ? `CONCAT('a''', ${nul}, ${nul}, 'b')` : `'a''' || ${nul} || ${nul} || 'b'`;
         const type = engine.name === 'mssql' ? 'NVARCHAR(20)' : 'VARCHAR(20)';
         await place.client.raw(`CREATE TABLE ${ref('n')} (${q('id')} INTEGER, ${q('s')} ${type})`);
         await place.client.raw(`INSERT INTO ${ref('n')} VALUES (1, ${text})`);
         await place.client.raw(`INSERT INTO ${ref('n')} VALUES (2, 'x')`);
         const read = async () => (await place.client.raw(`SELECT * FROM ${ref('n')} ORDER BY ${q('id')}`)).rows;
         const before = await read();
         expect(before[0].s).toContain('\0\0b');
         expect(await run(createExporter('n') as never)).toBeUndefined();
         expect(await load()).toEqual([]);
         expect(await read()).toEqual(before);
      });

      it.runIf(['sqlite', 'firebird'].includes(engine.name))('keeps the bytes of a text that is not UTF-8', async () => {
         const isFirebird = engine.name === 'firebird';
         const value = isFirebird ? 'x\'61E962\'' : 'CAST(x\'61E962\' AS TEXT)';
         await place.client.raw(`CREATE TABLE ${ref('raw')} (${q('id')} INTEGER, ${q('s')} VARCHAR(10)${isFirebird ? ' CHARACTER SET NONE' : ''}, ${q('b')} ${isFirebird ? 'BLOB SUB_TYPE TEXT CHARACTER SET NONE' : 'TEXT'})`);
         await place.client.raw(`INSERT INTO ${ref('raw')} VALUES (1, 'plain', 'plain')`);
         await place.client.raw(`INSERT INTO ${ref('raw')} VALUES (2, ${value}, ${value})`);
         await place.client.raw(`INSERT INTO ${ref('raw')} VALUES (3, 'è \uFFFD', 'è \uFFFD')`);
         const read = async () => (await place.client.raw(isFirebird
            ? `SELECT ${q('id')}, CAST(${q('s')} AS VARCHAR(10) CHARACTER SET OCTETS) AS S, CAST(CAST(${q('b')} AS BLOB SUB_TYPE BINARY) AS VARCHAR(10) CHARACTER SET OCTETS) AS B FROM ${ref('raw')} ORDER BY 1`
            : `SELECT id, hex(s) AS s, hex(b) AS b FROM ${ref('raw')} ORDER BY 1`)).rows;
         const before = await read();
         expect(JSON.stringify(before)).toMatch(isFirebird ? /97,233,98.*97,233,98/ : /61E962.*61E962/);
         expect(await run(createExporter('raw') as never)).toBeUndefined();
         expect(await load()).toEqual([]);
         expect(await read()).toEqual(before);
      });

      it('a dump that was cut loses no rows', async () => {
         if (engine.name !== 'sqlite') return; // The others don't write a transaction, or roll it back when the connection closes
         await place.client.raw('CREATE TABLE cut (id INTEGER)');
         await place.client.raw('INSERT INTO cut VALUES (1), (2)');
         expect(await run(createExporter('cut') as never)).toBeUndefined();
         const text = fs.readFileSync(file, 'utf8');
         const [error] = await load(text.slice(0, text.indexOf('INSERT INTO')));
         expect(error).toContain('COMMIT');
         expect((await place.client.raw('SELECT * FROM cut')).rows).toHaveLength(2);
      });

      it.runIf(['mysql', 'maria'].includes(engine.name))('a server with ANSI_QUOTES gives a dump that can be read back', async () => {
         const [{ mode }] = (await place.client.raw('SELECT @@GLOBAL.sql_mode AS mode')).rows;
         try {
            await place.client.raw('SET GLOBAL sql_mode = \'ANSI_QUOTES\'');
            await place.client.raw(`CREATE TABLE ${ref('ansi')} (${q('id')} INTEGER PRIMARY KEY, ${q('s')} VARCHAR(9) DEFAULT 'x')`);
            await place.client.raw(`INSERT INTO ${ref('ansi')} VALUES (1, 'a"b')`);
            expect(await run(createExporter('ansi') as never)).toBeUndefined();
            expect(fs.readFileSync(file, 'utf8')).toContain('CREATE TABLE `ansi`');
            expect(await load()).toEqual([]);
            expect((await place.client.raw(`SELECT * FROM ${ref('ansi')}`)).rows).toEqual([{ id: 1, s: 'a"b' }]);
         }
         finally {
            await place.client.raw(`SET GLOBAL sql_mode = '${mode}'`);
         }
      });

      it.runIf(engine.name === 'pg')('refuses the rows that a policy hides to the user', async () => {
         const role = 'it_export_role';
         await place.client.raw(`CREATE TABLE ${ref('rls')} (id INTEGER); INSERT INTO ${ref('rls')} VALUES (1), (2); ALTER TABLE ${ref('rls')} ENABLE ROW LEVEL SECURITY; CREATE POLICY p ON ${ref('rls')} USING (id = 1)`);
         await place.client.raw(`CREATE ROLE ${role} LOGIN PASSWORD 'x'; GRANT USAGE ON SCHEMA ${q(place.schema)} TO ${role}; GRANT SELECT ON ${ref('rls')} TO ${role}`);
         const user = await engine.connect({ overrides: { user: role, password: 'x' } });
         try {
            expect(await run(createExporter('rls', user) as never)).toContain('row-level security');
            expect(fs.existsSync(file)).toBe(false);
         }
         finally {
            await user.destroy();
            await place.client.raw(`DROP OWNED BY ${role}; DROP ROLE ${role}`);
         }
      });

      it.runIf(engine.name === 'mssql')('names the encrypted modules it leaves out', async () => {
         await place.client.raw(`CREATE VIEW ${ref('a\rDROP')} WITH ENCRYPTION AS SELECT 1 AS n`, { split: false });
         const options = { schema: place.schema, tables: [] as never[], includes: { views: true }, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' };
         expect(await run(getEngine(engine.name).createExporter(place.client, [], options as never) as never)).toBeUndefined();
         const text = fs.readFileSync(file, 'utf8');
         expect(text).toMatch(/^-- The view a\n-- DROP is not in this dump/m);
         expect(await load(text)).toEqual([]);
      });

      it.runIf(engine.name === 'mssql')('names the sequences, synonyms and types it leaves out', async () => {
         const name = (object: string) => `${q(place.schema)}.${q(object)}`;
         const type = 'it_safety_type';
         try {
            for (const sql of [
               `CREATE SEQUENCE ${name('used')}`,
               `CREATE SEQUENCE ${name('free')}`,
               `CREATE SYNONYM ${name('alias')} FOR ${name('numbered')}`,
               `CREATE TYPE dbo.${type} FROM VARCHAR(7)`,
               `CREATE TYPE ${name('list')} AS TABLE (id INT)`,
               `CREATE TABLE ${name('numbered')} (id INT DEFAULT NEXT VALUE FOR ${name('used')}, code dbo.${type})`
            ]) await place.client.raw(sql, { split: false });
            const told = async (exporter: unknown) => {
               expect(await run(exporter as never)).toBeUndefined();
               return [...fs.readFileSync(file, 'utf8').matchAll(/^-- The (.+) is not in this dump: what/gm)].map(match => match[1]);
            };

            expect(await told(createExporter('numbered'))).toEqual(['sequence used', `type dbo.${type}`]);
            const options = { schema: place.schema, tables: [] as never[], includes: { routines: true }, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' };
            expect(await told(getEngine(engine.name).createExporter(place.client, [], options as never))).toEqual(['sequence free', 'sequence used', 'synonym alias', 'type list']);
         }
         finally {
            await place.client.raw(`DROP TABLE IF EXISTS ${name('numbered')}`);
            await place.client.raw(`DROP TYPE IF EXISTS dbo.${type}`);
         }
      });

      it.runIf(engine.name === 'firebird')('names the functions, packages, DDL triggers and external procedures it leaves out', async () => {
         const raw = (sql: string) => place.client.raw(sql, { split: false });
         for (const sql of [
            'CREATE FUNCTION F_USED (A INTEGER) RETURNS INTEGER DETERMINISTIC AS BEGIN RETURN A * 2; END',
            'CREATE FUNCTION F_CHECK (A INTEGER) RETURNS INTEGER AS BEGIN RETURN A; END',
            'CREATE FUNCTION F_FREE RETURNS INTEGER AS BEGIN RETURN 1; END',
            'CREATE PACKAGE PK AS BEGIN FUNCTION INNER_F RETURNS INTEGER; END',
            'CREATE PACKAGE BODY PK AS BEGIN FUNCTION INNER_F RETURNS INTEGER AS BEGIN RETURN 1; END END',
            'CREATE TABLE USING_F (ID INTEGER, N COMPUTED BY (F_USED(ID)), CHECK (F_CHECK(ID) > 0))',
            'CREATE TRIGGER T_FREE FOR USING_F BEFORE INSERT AS BEGIN NEW.ID = F_FREE(); END',
            'CREATE PROCEDURE P_EXT (A INTEGER) RETURNS (N INTEGER) EXTERNAL NAME \'udrcpp_example!gen_rows\' ENGINE UDR',
            'CREATE TRIGGER T_DDL AFTER CREATE EXCEPTION AS BEGIN END'
         ]) await raw(sql);
         const told = async (exporter: unknown) => {
            expect(await run(exporter as never)).toBeUndefined();
            return [...fs.readFileSync(file, 'utf8').matchAll(/^-- The (.+) is not in this dump: what/gm)].map(match => match[1]);
         };

         expect(await told(createExporter('USING_F'))).toEqual(['function F_CHECK', 'function F_USED']);
         const options = { schema: place.schema, tables: [] as never[], includes: { triggers: true, routines: true }, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' };
         expect((await told(getEngine(engine.name).createExporter(place.client, [], options as never))).sort())
            .toEqual(['function F_CHECK', 'function F_FREE', 'function F_USED', 'package PK', 'procedure P_EXT', 'trigger T_DDL']);
      });

      it.runIf(engine.name === 'mssql')('a table replaced by its dump keeps its security policy, and the others theirs', async () => {
         const raw = (sql: string) => place.client.raw(sql, { split: false });
         const allowed = `${q(place.schema)}.${q('permitted')}`;
         const policies = async () => (await raw(`
            SELECT s.name, s.is_enabled AS isEnabled, OBJECT_NAME(p.target_object_id) AS [table], p.operation_desc AS operation
            FROM sys.security_policies s JOIN sys.security_predicates p ON p.object_id = s.object_id
            WHERE s.schema_id = SCHEMA_ID('${place.schema}') ORDER BY 3, 4`)).rows;
         for (const table of ['closed', 'other']) await raw(`CREATE TABLE ${ref(table)} (id INT)`);
         await raw(`INSERT INTO ${ref('closed')} VALUES (1), (2)`);
         await raw(`CREATE FUNCTION ${ref('permitted')} (@id INT) RETURNS TABLE WITH SCHEMABINDING AS RETURN SELECT 1 AS ok WHERE @id < 9`);
         await raw(`CREATE SECURITY POLICY ${ref('it\'s')} ADD FILTER PREDICATE ${allowed}(id) ON ${ref('closed')}, ADD BLOCK PREDICATE ${allowed}(id) ON ${ref('closed')} BEFORE UPDATE, ADD FILTER PREDICATE ${allowed}(id) ON ${ref('other')}`);
         const before = await policies();
         expect(before).toHaveLength(3);

         expect(await run(createExporter('closed') as never)).toBeUndefined();
         expect(await load()).toEqual([]);
         expect(await policies()).toEqual(before);

         // Without the policy it's created again, for the table of the dump
         await raw(`DROP SECURITY POLICY ${ref('it\'s')}`);
         expect(await load()).toEqual([]);
         expect(await policies()).toEqual(before.filter(({ table }: { table: string }) => table === 'closed'));
         expect((await raw(`SELECT id FROM ${ref('closed')}`)).rows).toHaveLength(2);

         // A table that can't be dropped must not lose it
         await raw(`CREATE VIEW ${ref('bound')} WITH SCHEMABINDING AS SELECT id FROM ${ref('closed')}`);
         expect(await load()).not.toEqual([]);
         expect(await policies()).toHaveLength(2);
      });

      it.runIf(engine.name === 'mssql')('refuses the rows that a security policy hides, also to who can\'t see the policy', async () => {
         const login = 'it_export_reader';
         const raw = (sql: string) => place.client.raw(sql, { split: false });
         const tabUid = 'it-export-open';
         let user: typeof place.client;
         try {
            for (const table of ['rls', 'allowed', 'plain']) {
               await raw(`CREATE TABLE ${ref(table)} (id INT)`);
               await raw(`INSERT INTO ${ref(table)} VALUES (1), (2), (3)`);
            }
            await raw(`CREATE FUNCTION ${ref('visible')} (@id INT, @max INT) RETURNS TABLE WITH SCHEMABINDING AS RETURN SELECT 1 AS ok WHERE @id <= @max`);
            await raw(`CREATE SECURITY POLICY ${ref('rules')} ADD FILTER PREDICATE ${ref('visible')}(id, 1) ON ${ref('rls')}, ADD FILTER PREDICATE ${ref('visible')}(id, 9) ON ${ref('allowed')}`);
            await raw(`CREATE LOGIN ${login} WITH PASSWORD = 'Antares_Test1!'`);
            await raw(`CREATE USER ${login} FOR LOGIN ${login}; GRANT SELECT ON SCHEMA::${q(place.schema)} TO ${login}`);
            user = await engine.connect({ overrides: { user: login, password: 'Antares_Test1!' } });
            // Rows of a transaction still open are not hidden ones
            await place.client.raw(`INSERT INTO ${ref('plain')} VALUES (4)`, { split: false, autocommit: false, tabUid });

            for (const client of [place.client, user]) {
               expect(await run(createExporter('rls', client) as never)).toContain('security policy');
               expect(fs.existsSync(file)).toBe(false);
               for (const table of ['allowed', 'plain']) {
                  expect(await run(createExporter(table, client) as never)).toBeUndefined();
                  expect(fs.readFileSync(file, 'utf8')).toContain('(3)');
                  expect(fs.readFileSync(file, 'utf8').includes('This user can\'t see the security policies')).toBe(client === user);
                  fs.rmSync(file);
               }
            }
         }
         finally {
            await place.client.rollbackTab(tabUid);
            await user?.destroy();
            await raw(`DROP SECURITY POLICY IF EXISTS ${ref('rules')}`);
            await raw(`DROP FUNCTION IF EXISTS ${ref('visible')}`);
            await raw(`DROP USER IF EXISTS ${login}; IF SUSER_ID('${login}') IS NOT NULL DROP LOGIN ${login}`);
         }
      });

      // The others read from a file, or can't be disconnected here
      it.runIf(['mysql', 'maria', 'pg', 'mssql', 'firebird'].includes(engine.name))('fails when the connection is lost', async () => {
         await place.client.raw(`CREATE TABLE ${ref('big')} (${q('id')} INTEGER, ${q('s')} VARCHAR(400))`);
         await place.client.raw(`INSERT INTO ${ref('big')} VALUES (1, '${'x'.repeat(390)}')`);
         for (let i = 0; i < (engine.name === 'firebird' ? 14 : 16); i++) await place.client.raw(`INSERT INTO ${ref('big')} SELECT ${q('id')}, ${q('s')} FROM ${ref('big')}`);

         const exporter = createExporter('big');
         // The connection of the dump, as the driver sees it when the server or the network goes away
         exporter.on('progress', ({ op }: { op: string }) => {
            if (op !== 'WRITE') return;
            setTimeout(() => {
               // eslint-disable-next-line @typescript-eslint/no-explicit-any
               const { _connection: connection, _pool: pool, _db: db } = exporter as any;
               if (engine.name === 'pg') connection.connection.stream.destroy();
               else if (engine.name === 'firebird') db.connection._socket.destroy();
               else if (engine.name === 'mssql') pool.pool.used[0]?.resource.socket.destroy();
               else connection.connection.stream.destroy();
            }, 30);
         });
         expect(await run(exporter as never)).toBeTruthy();
         expect(fs.existsSync(file)).toBe(false);
      }, 60000);
   });
}
