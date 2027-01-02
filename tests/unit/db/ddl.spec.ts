/**
 * DDL generators are pure: they build SQL without a connection.
 * The clients must execute exactly what the generators build.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { describe, expect, it } from 'vitest';

import { FirebirdSQLClient } from '../../../src/main/libs/clients/FirebirdSQLClient';
import { MySQLClient } from '../../../src/main/libs/clients/MySQLClient';
import { PostgreSQLClient } from '../../../src/main/libs/clients/PostgreSQLClient';
import { SQLiteClient } from '../../../src/main/libs/clients/SQLiteClient';
import { DdlGenerator } from '../../../src/main/libs/db/core/DdlGenerator';
import { FirebirdDdl } from '../../../src/main/libs/db/engines/firebird/FirebirdDdl';
import { MySQLDdl } from '../../../src/main/libs/db/engines/mysql/MySQLDdl';
import { PostgreSQLDdl } from '../../../src/main/libs/db/engines/postgresql/PostgreSQLDdl';
import { SQLiteDdl } from '../../../src/main/libs/db/engines/sqlite/SQLiteDdl';
import { SQLServerDdl } from '../../../src/main/libs/db/engines/sqlserver/SQLServerDdl';
import { buildFixtures, engineTypes } from '../clients/fixtures';
import { captureRaw, normalizeSql } from '../helpers/captureSql';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const engines: [string, DdlGenerator, () => Any, keyof typeof engineTypes][] = [
   ['mysql', new MySQLDdl(), () => new MySQLClient({ client: 'mysql', uid: 't', params: {} as never }), 'mysql'],
   ['pg', new PostgreSQLDdl(), () => new PostgreSQLClient({ client: 'pg', uid: 't', params: {} as never }), 'pg'],
   ['sqlite', new SQLiteDdl(), () => new SQLiteClient({ client: 'sqlite', uid: 't', params: {} as never }), 'sqlite'],
   ['firebird', new FirebirdDdl(), () => new FirebirdSQLClient({ client: 'firebird', uid: 't', params: {} as never }), 'firebird']
];

describe.each(engines)('%s DDL generator', (name, ddl: Any, createClient, types) => {
   const f = buildFixtures(engineTypes[types]);

   it('builds CREATE TABLE without a connection', () => {
      const sql = ddl.createTable(f.createTable);
      expect(sql).toMatch(/^CREATE TABLE/);
      expect(sql).toContain('products');
   });

   it('resolves types from the engine catalog', () => {
      expect(ddl.getTypeInfo(engineTypes[types].varchar.toLowerCase())).toMatchObject({ name: engineTypes[types].varchar });
      // #979: types missing from the catalog (enums, domains...) must not break ALTER TABLE
      expect(ddl.getTypeInfo('not_a_type')).toEqual({ name: 'NOT_A_TYPE', length: false, scale: false, collation: false, unsigned: false, zerofill: false });
   });

   it.each(['createTable', 'dropTable', 'createView', 'createTrigger', 'dropTrigger'])('client executes what %s builds', async method => {
      const client = createClient();
      const capture = captureRaw(client);
      const params: Record<string, unknown> = {
         createTable: f.createTable,
         dropTable: { schema: f.schema, table: f.table },
         createView: f.view,
         createTrigger: f.trigger,
         // PostgreSQL triggers belong to a table: `table.trigger`
         dropTrigger: { schema: f.schema, trigger: name === 'pg' ? `${f.trigger.table}.${f.trigger.name}` : f.trigger.name }
      };

      await client[method](params[method]);

      expect(capture.sql.at(-1)).toBe(normalizeSql(ddl[method](params[method])));
   });
});

describe('MySQL DDL column CHECK', () => {
   const ddl = new MySQLDdl();
   const field = { name: 'payload', orgName: 'data', type: 'LONGTEXT', nullable: true, default: 'NULL', check: 'json_valid(`data`)' };
   const params = (changes: Any[], additions: Any[] = []): Any => ({
      schema: 's',
      table: 't',
      additions,
      changes,
      deletions: [],
      tableStructure: { name: 't', fields: [...changes, ...additions], foreigns: [], indexes: [] },
      indexChanges: { additions: [], changes: [], deletions: [] },
      foreignChanges: { additions: [], changes: [], deletions: [] },
      checkChanges: { additions: [], changes: [], deletions: [] },
      options: {}
   });

   it('keeps the CHECK of a changed column, following its rename (#757)', () => {
      const sql = normalizeSql(ddl.alterTable(params([field])));
      expect(sql).toContain('CHANGE COLUMN `data` `payload` LONGTEXT NULL DEFAULT NULL CHECK (json_valid(`payload`))');
   });

   it('does not copy a CHECK into added columns', () => {
      const sql = normalizeSql(ddl.alterTable(params([], [{ ...field, orgName: undefined }])));
      expect(sql).not.toContain('CHECK');
   });
});

describe('partial indexes', () => {
   const partial = { name: 'users_email_uq', fields: ['email'], type: 'UNIQUE', where: 'deleted_at IS NULL' };
   const alter = (indexChanges: Any): Any => ({
      schema: 's',
      table: 't',
      additions: [],
      changes: [],
      deletions: [],
      tableStructure: { name: 't', fields: [], foreigns: [], indexes: [] },
      indexChanges: { additions: [], changes: [], deletions: [], ...indexChanges },
      foreignChanges: { additions: [], changes: [], deletions: [] },
      checkChanges: { additions: [], changes: [], deletions: [] },
      options: {}
   });
   const table = (indexes: Any[]): Any => ({ schema: 's', fields: [], foreigns: [], indexes, options: { name: 't' } });

   describe('PostgreSQL', () => {
      const ddl = new PostgreSQLDdl();

      it('creates a partial unique index instead of a UNIQUE constraint', () => {
         const sql = normalizeSql(ddl.createTable(table([partial])));
         expect(sql).toContain('CREATE UNIQUE INDEX "users_email_uq" ON "s"."t" ("email") WHERE deleted_at IS NULL');
         expect(sql).not.toContain('CONSTRAINT');
      });

      it('adds a partial index', () => {
         expect(normalizeSql(ddl.alterTable(alter({ additions: [partial] }))))
            .toBe('CREATE UNIQUE INDEX "users_email_uq" ON "s"."t" ("email") WHERE deleted_at IS NULL;');
         expect(normalizeSql(ddl.alterTable(alter({ additions: [{ ...partial, type: 'INDEX' }] }))))
            .toBe('CREATE INDEX "users_email_uq" ON "s"."t" ("email") WHERE deleted_at IS NULL;');
      });

      it('drops a partial unique index with DROP INDEX', () => {
         expect(normalizeSql(ddl.alterTable(alter({ deletions: [partial] })))).toBe('DROP INDEX "users_email_uq";');
      });

      it('drops the UNIQUE constraint before the partial index that replaces it', () => {
         const change = { ...partial, oldName: 'users_email_uq', oldType: 'UNIQUE' };
         expect(normalizeSql(ddl.alterTable(alter({ changes: [change] }))))
            .toBe('ALTER TABLE "s"."t" DROP CONSTRAINT "users_email_uq";CREATE UNIQUE INDEX "users_email_uq" ON "s"."t" ("email") WHERE deleted_at IS NULL;');
      });

      it('replaces a partial unique index with a UNIQUE constraint', () => {
         const change = { ...partial, where: undefined as string, oldName: 'users_email_uq', oldType: 'UNIQUE', oldWhere: partial.where };
         expect(normalizeSql(ddl.alterTable(alter({ changes: [change] }))))
            .toBe('DROP INDEX "users_email_uq"; ALTER TABLE "s"."t" ADD CONSTRAINT "users_email_uq" UNIQUE ("email");');
      });

      it('quotes the old names of changed indexes and constraints', () => {
         const change = (type: string) => ({ name: 'New', fields: ['email'], type, oldName: 'Old Name', oldType: type });
         expect(normalizeSql(ddl.alterTable(alter({ changes: [change('INDEX')] })))).toContain('DROP INDEX "Old Name"');
         expect(normalizeSql(ddl.alterTable(alter({ changes: [change('UNIQUE')] })))).toContain('DROP CONSTRAINT "Old Name"');
         expect(normalizeSql(ddl.alterTable(alter({ changes: [change('PRIMARY')] })))).toContain('DROP CONSTRAINT "Old Name"');
      });
   });

   describe('SQLite', () => {
      it('creates a partial index', () => {
         expect(normalizeSql(new SQLiteDdl().createTable(table([partial]))))
            .toContain('CREATE UNIQUE INDEX "s"."users_email_uq" ON "t" ("email") WHERE deleted_at IS NULL');
      });
   });

   describe('Firebird (5+)', () => {
      const ddl = new FirebirdDdl();

      it('creates a partial unique index instead of a UNIQUE constraint', () => {
         const sql = normalizeSql(ddl.createTable(table([partial])));
         expect(sql).toContain('CREATE UNIQUE INDEX "users_email_uq" ON "t" ("email") WHERE deleted_at IS NULL');
         expect(sql).not.toContain('CONSTRAINT');
      });

      it('adds partial indexes', () => {
         expect(normalizeSql(ddl.alterTable(alter({ additions: [partial, { ...partial, name: 'ix', type: 'INDEX' }] }), new Set())))
            .toBe('CREATE UNIQUE INDEX "users_email_uq" ON "t" ("email") WHERE deleted_at IS NULL; CREATE INDEX "ix" ON "t" ("email") WHERE deleted_at IS NULL');
      });

      it('replaces a UNIQUE constraint with a partial index', () => {
         const change = { ...partial, oldName: 'users_email_uq', oldType: 'UNIQUE' };
         expect(normalizeSql(ddl.alterTable(alter({ changes: [change] }), new Set(['users_email_uq']))))
            .toBe('ALTER TABLE "t" DROP CONSTRAINT "users_email_uq"; CREATE UNIQUE INDEX "users_email_uq" ON "t" ("email") WHERE deleted_at IS NULL');
      });
   });
});

describe('generated columns', () => {
   const field = { name: 'total', orgName: 'total', type: 'INTEGER', nullable: true, default: null as string, generated: 'a * 3', generatedStorage: 'STORED', orgGenerated: 'a * 2', orgGeneratedStorage: 'STORED' };
   const alter = (change: Any): Any => ({
      schema: 's',
      table: 't',
      additions: [],
      changes: [change],
      deletions: [],
      tableStructure: { name: 't', fields: [{ name: 'a' }, change], foreigns: [], indexes: [] },
      indexChanges: { additions: [], changes: [], deletions: [] },
      foreignChanges: { additions: [], changes: [], deletions: [] },
      checkChanges: { additions: [], changes: [], deletions: [] },
      options: {}
   });
   const pg = (version: string) => {
      const ddl = new PostgreSQLDdl();
      ddl.serverVersion = version;
      return ddl;
   };

   describe('PostgreSQL', () => {
      it('creates a generated column without default', () => {
         expect(normalizeSql(pg('18').createTable({ schema: 's', fields: [{ ...field, default: '1' }], foreigns: [], indexes: [], options: { name: 't' } } as Any)))
            .toContain('"total" INTEGER GENERATED ALWAYS AS (a * 3) STORED');
      });

      it('changes the expression with SET EXPRESSION from 17, otherwise replaces the column', () => {
         expect(normalizeSql(pg('17.2').alterTable(alter(field)))).toContain('ALTER COLUMN "total" SET EXPRESSION AS (a * 3)');
         const sql = normalizeSql(pg('16.4').alterTable(alter(field)));
         expect(sql).toContain('DROP COLUMN "total", ADD COLUMN "total" INTEGER GENERATED ALWAYS AS (a * 3) STORED');
         expect(sql).not.toContain('USING');
      });

      it('replaces the column when the storage changes', () => {
         expect(normalizeSql(pg('18').alterTable(alter({ ...field, generated: 'a * 2', generatedStorage: 'VIRTUAL' }))))
            .toContain('DROP COLUMN "total", ADD COLUMN "total" INTEGER GENERATED ALWAYS AS (a * 2) VIRTUAL');
      });

      it('turns a generated column into a regular one with DROP EXPRESSION from 13', () => {
         const change = { ...field, generated: undefined as string, generatedStorage: undefined as string };
         expect(normalizeSql(pg('13').alterTable(alter(change)))).toContain('ALTER COLUMN "total" DROP EXPRESSION');
         expect(() => pg('12.5').alterTable(alter(change))).toThrow(/PostgreSQL 12/);
      });

      it('leaves the generation of changes built without it', () => {
         const change: Any = { ...field };
         delete change.orgGenerated;
         delete change.orgGeneratedStorage;
         expect(normalizeSql(pg('16').alterTable(alter(change)))).not.toMatch(/EXPRESSION|DROP COLUMN|DEFAULT/);
      });
   });

   describe('MySQL', () => {
      it('keeps CHANGE COLUMN for a new expression, replaces the column in its place when the storage changes', () => {
         const ddl = new MySQLDdl();
         expect(normalizeSql(ddl.alterTable(alter({ ...field, type: 'INT' }))))
            .toContain('CHANGE COLUMN `total` `total` INT AS (a * 3) STORED');
         expect(normalizeSql(ddl.alterTable(alter({ ...field, type: 'INT', generatedStorage: 'VIRTUAL' }))))
            .toContain('DROP COLUMN `total`, ADD COLUMN `total` INT AS (a * 3) VIRTUAL AFTER `a`');
      });
   });

   describe('Firebird', () => {
      it('alters a computed column with COMPUTED BY', () => {
         const sql = normalizeSql(new FirebirdDdl().alterTable(alter(field), new Set()));
         expect(sql).toContain('ALTER COLUMN "total" TYPE INTEGER COMPUTED BY (a * 3)');
         expect(sql).not.toContain('NOT NULL');
      });
   });
});

describe('SQL Server indexes', () => {
   const none = { additions: [] as Any[], changes: [] as Any[], deletions: [] as Any[] };
   const create = (...indexes: Any[]) => normalizeSql(new SQLServerDdl().createTable({
      schema: 's', fields: [{ name: 'a', type: 'INT' }] as Any, foreigns: [], indexes, options: { name: 't' }
   }));
   const alter = (indexChanges: Any) => normalizeSql(new SQLServerDdl().alterTable({
      schema: 's',
      table: 't',
      ...none,
      tableStructure: { name: 't', fields: [], foreigns: [], indexes: [] },
      indexChanges: { ...none, ...indexChanges },
      foreignChanges: none,
      checkChanges: none,
      options: {}
   }));

   it('writes the kind only where it is not the default one', () => {
      expect(create({ name: 'pk', type: 'PRIMARY', fields: ['a'], indexType: 'CLUSTERED' })).toContain('CONSTRAINT [pk] PRIMARY KEY ([a])');
      expect(create({ name: 'pk', type: 'PRIMARY', fields: ['a'], indexType: 'NONCLUSTERED' })).toContain('CONSTRAINT [pk] PRIMARY KEY NONCLUSTERED ([a])');
      expect(create({ name: 'uq', type: 'UNIQUE', fields: ['a'], indexType: 'NONCLUSTERED' })).toContain('CONSTRAINT [uq] UNIQUE ([a])');
      expect(create({ name: 'uq', type: 'UNIQUE', fields: ['a'], indexType: 'CLUSTERED' })).toContain('CONSTRAINT [uq] UNIQUE CLUSTERED ([a])');
      expect(create({ name: 'i', type: 'INDEX', fields: ['a'], indexType: 'NONCLUSTERED' })).toContain('CREATE INDEX [i] ON [s].[t] ([a])');
      expect(create({ name: 'i', type: 'INDEX', fields: ['a'], indexType: 'CLUSTERED' })).toContain('CREATE CLUSTERED INDEX [i] ON [s].[t] ([a])');
      expect(create({ name: 'i', type: 'INDEX', fields: ['a'], indexType: 'BTREE' })).toContain('CREATE INDEX [i] ON [s].[t] ([a])'); // The one of a new index of the table designer
   });

   it('writes descending and included columns', () => {
      expect(create({ name: 'pk', type: 'PRIMARY', fields: ['a', 'b'], descending: ['b'] })).toContain('PRIMARY KEY ([a], [b] DESC)');
      expect(create({ name: 'i', type: 'INDEX', fields: ['a'], descending: ['a'], include: ['b', 'c ]'], where: 'a > 1' }))
         .toContain('CREATE INDEX [i] ON [s].[t] ([a] DESC) INCLUDE ([b], [c ]]]) WHERE a > 1');
   });

   it('writes a unique index with included columns as an index: a constraint can\'t have them', () => {
      expect(create({ name: 'uq', type: 'UNIQUE', fields: ['a'], include: ['b'] })).toContain('CREATE UNIQUE INDEX [uq] ON [s].[t] ([a]) INCLUDE ([b])');
   });

   it('leaves out an included column that became one of the key', () => {
      expect(create({ name: 'i', type: 'INDEX', fields: ['a', 'b'], include: ['b'] })).toMatch(/\(\[a\], \[b\]\)$/);
   });

   it('keeps the kind of a changed index, not the one of its old type', () => {
      const change = { name: 'x', oldName: 'x', fields: ['a'], indexType: 'NONCLUSTERED' };
      expect(alter({ changes: [{ ...change, type: 'PRIMARY', oldType: 'PRIMARY' }] })).toContain('ADD CONSTRAINT [x] PRIMARY KEY NONCLUSTERED ([a])');
      expect(alter({ changes: [{ ...change, type: 'PRIMARY', oldType: 'INDEX' }] })).toContain('ADD CONSTRAINT [x] PRIMARY KEY ([a])');
   });

   it('creates the clustered index first: a new primary key would take its place', () => {
      const sql = alter({
         additions: [{ name: 'pk', type: 'PRIMARY', fields: ['a'], indexType: 'BTREE' }],
         changes: [{ name: 'i', oldName: 'i', type: 'INDEX', oldType: 'INDEX', fields: ['b'], indexType: 'CLUSTERED' }]
      });
      expect(sql.indexOf('CREATE CLUSTERED INDEX')).toBeLessThan(sql.indexOf('PRIMARY KEY'));
      expect(sql).toContain('CREATE CLUSTERED INDEX');
   });
});

const alterEngines: [string, () => Any, string, string][] = [
   ['MySQL', () => new MySQLDdl(), '`', '`'],
   ['PostgreSQL', () => new PostgreSQLDdl(), '"', '"'],
   ['Firebird', () => new FirebirdDdl(), '"', '"'],
   ['SQL Server', () => new SQLServerDdl(), '[', ']']
];

describe.each(alterEngines)('%s foreign keys on several columns', (engine, createDdl, open, close) => {
   const none = { additions: [] as Any[], changes: [] as Any[], deletions: [] as Any[] };
   const q = (...names: string[]) => names.map(name => `${open}${name}${close}`).join(', ');
   const row = (field: string, refField: string, refSchema = 's') =>
      ({ constraintName: 'fk', oldName: 'old_fk', table: 't', field, refSchema, refTable: 'p', refField, onUpdate: 'CASCADE', onDelete: 'CASCADE' });
   const alter = (foreignChanges: Any) => normalizeSql(createDdl().alterTable({
      schema: 's',
      table: 't',
      ...none,
      tableStructure: { name: 't', fields: [], foreigns: [], indexes: [] },
      indexChanges: none,
      foreignChanges: { ...none, ...foreignChanges },
      checkChanges: none,
      options: {}
   }));
   const pair = [row('Shop', 'P Shop'), row('Nr', 'P Nr')];
   const count = (sql: string, text: string) => sql.split(text).length - 1;

   it.each(['additions', 'changes'])('writes one constraint for %s', kind => {
      const sql = alter({ [kind]: pair });
      expect(count(sql, 'FOREIGN KEY (')).toBe(1);
      expect(sql).toContain(`FOREIGN KEY (${q('Shop', 'Nr')}) REFERENCES`);
      expect(sql).toContain(`(${q('P Shop', 'P Nr')})`);
      expect(count(sql, q('old_fk'))).toBe(kind === 'changes' ? 1 : 0);
   });

   it('writes no empty statement when only a key is added', () => {
      expect(count(alter({ additions: pair }), 'ALTER TABLE')).toBe(1);
   });

   it('drops the constraint once', () => {
      expect(count(alter({ deletions: pair }), 'DROP ')).toBe(1);
   });

   it.runIf(engine !== 'Firebird')('references a table of another schema', () => {
      for (const kind of ['additions', 'changes'])
         expect(alter({ [kind]: [row('Shop', 'Id', 'other')] })).toContain(`REFERENCES ${q('other')}.${q('p')} (${q('Id')})`);
   });
});

describe('PostgreSQL routine parameters', () => {
   const params = (...parameters: Record<string, string>[]) => ({
      schema: 'public', name: 'p', language: 'sql', security: 'INVOKER', sql: '$$$$', returns: 'integer', parameters
   }) as never;

   it('writes their default value, except for the OUT ones and the empty ones', () => {
      const ddl = new PostgreSQLDdl();
      const routine = params(
         { context: 'OUT', name: 'r', type: 'INTEGER', default: '1' },
         { context: 'IN', name: 'a', type: 'INTEGER', default: ' ' },
         { context: 'INOUT', name: 'b', type: 'TEXT', default: '\'x, y\'::text' }
      );
      const expected = '(OUT r INTEGER,IN a INTEGER,INOUT b TEXT DEFAULT \'x, y\'::text)';
      expect(ddl.createRoutine(routine)).toContain(expected);
      expect(ddl.createFunction(routine)).toContain(expected);
   });
});

describe('Firebird SQL SECURITY', () => {
   it('is written only when it was chosen', () => {
      const ddl = new FirebirdDdl();
      const routine = (security: string) => ({ name: 'p', sql: 'BEGIN END', parameters: [], security }) as never;
      expect(ddl.createRoutine(routine('INVOKER'))).toContain('SQL SECURITY INVOKER');
      expect(ddl.createRoutine(routine(''))).not.toContain('SECURITY');
   });

   it('is offered from Firebird 4, where a new procedure leaves it to the database', () => {
      expect(resolveCustomizations('firebird', '3.0.12').routineSecurity).toBe(false);
      expect(resolveCustomizations('firebird', '4.0.5')).toMatchObject({ routineSecurity: true, routineSecurityValues: ['', 'DEFINER', 'INVOKER'] });
   });
});
