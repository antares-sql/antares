/**
 * Comparison of two schemas on real servers. A schema copied by Antares must have no differences from its source: each
 * one found here would be a false alarm for the user, or something the copy loses.
 */
import { getTestProfile } from 'common/libs/testConnections';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { compareConnections } from '../../src/main/libs/schemaDiff/compareConnections';
import { copy } from './helpers/copy';
import { describeDiff } from './helpers/describeDiff';
import { EngineName, getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const isLegacy = getTestProfile() === 'legacy';
const SRC = 'it_diff_src';
const DST = 'it_diff_dst';

interface Scenario {
   /** `$` is the schema with the dot, quoted, where the names need it */
   setup: string[];
   /** What a copy leaves out, or names with their schema that it doesn't rewrite: written in both schemas */
   both?: string[];
   /** Known defects of the exporter, found by this test */
   badlyCopied?: string[];
   /** Written on the copy */
   changes: string[];
   /** What the changes above must give: `type name status risk`, and the changes of the tables */
   expected: string[];
}

const mysql: Scenario = {
   setup: [
      `CREATE TABLE $parent (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, code CHAR(4) NOT NULL DEFAULT 'it''s', name VARCHAR(50) DEFAULT NULL COMMENT 'the "name"',
         price DECIMAL(10,2) NOT NULL DEFAULT 0, flags BIT(4) DEFAULT b'101', kind ENUM('a','b, c','d''e') DEFAULT 'a', is_on TINYINT(1) DEFAULT 1, back VARCHAR(20) DEFAULT 'a\\\\b',
         created DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), doc JSON, UNIQUE KEY uq_code (code, name(10)), KEY by_name (name DESC), FULLTEXT KEY ft (name)) COMMENT 'the parents'`,
      `CREATE TABLE $child (id INT PRIMARY KEY, parent_id INT UNSIGNED, a INT, b INT, total INT GENERATED ALWAYS AS (a + b) STORED, label VARCHAR(60) GENERATED ALWAYS AS (CONCAT(a, '''x''')) VIRTUAL,
         CONSTRAINT fk_child FOREIGN KEY (parent_id) REFERENCES parent (id) ON DELETE CASCADE, CONSTRAINT positive CHECK (a > 0 AND b <> 7))`,
      'CREATE TABLE $`Odd ``name` (`a b` INT, `order` TEXT, INDEX (`a b`))',
      'CREATE VIEW $v AS SELECT id, name FROM $parent WHERE name <> \'x  y\'',
      'CREATE VIEW $v_of_v AS SELECT COUNT(*) AS n FROM $v',
      'CREATE FUNCTION $f (a INT, b DECIMAL(5,2)) RETURNS VARCHAR(20) DETERMINISTIC COMMENT \'fun\' RETURN CONCAT(a, b)',
      'CREATE PROCEDURE $p (IN a INT, OUT b INT) SQL SECURITY INVOKER BEGIN\n   -- comment\n   SELECT COUNT(*) INTO b FROM child;\nEND',
      'CREATE TRIGGER $tr BEFORE INSERT ON $child FOR EACH ROW BEGIN SET NEW.a = NEW.a + 1; END',
      'CREATE EVENT $ev ON SCHEDULE EVERY 1 DAY STARTS \'2035-01-01 00:00:00\' DO SELECT 1'
   ],
   changes: [
      'ALTER TABLE $parent ADD extra INT, DROP COLUMN is_on, MODIFY name VARCHAR(80), DROP INDEX uq_code',
      'ALTER TABLE $child DROP FOREIGN KEY fk_child',
      'CREATE TABLE $only_there (id INT)',
      'DROP VIEW $v_of_v',
      'DROP FUNCTION $f'
   ],
   expected: [
      'table parent change losesData', '  column name change mayFail type', '  column is_on create safe', '  column extra drop losesData', '  index uq_code create mayFail',
      'table child change mayFail', '  foreign fk_child create mayFail',
      'table only_there drop losesData', 'function f create safe', 'view v_of_v create safe'
   ]
};

const scenarios: Record<EngineName, Scenario> = {
   mysql,
   maria: { ...mysql, setup: mysql.setup.map(sql => sql.replace('KEY by_name (name DESC)', 'KEY by_name (name)')) },
   pg: {
      setup: [
         'CREATE TYPE $mood AS ENUM (\'ok\', \'it\'\'s bad\')',
         'CREATE TYPE $pair AS (a int, "B c" text)',
         'CREATE DOMAIN $positive AS int DEFAULT 1 CONSTRAINT above CHECK (VALUE > 0)',
         'CREATE SEQUENCE $free INCREMENT 5 START 10',
         'CREATE FUNCTION $twice (a int) RETURNS int LANGUAGE sql IMMUTABLE AS $$ SELECT a * 2 $$',
         `CREATE TABLE $parent (id serial PRIMARY KEY, name varchar(50) DEFAULT 'x' COLLATE "C", price numeric(10,2) NOT NULL DEFAULT 0, m $mood DEFAULT 'ok', p $positive, list int[] DEFAULT '{1,2}',
            created timestamptz DEFAULT now(), num int DEFAULT nextval('@free'), calc int DEFAULT 1 + 2, CONSTRAINT uq_name UNIQUE (name, price) DEFERRABLE)`,
         `CREATE TABLE $child (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, parent_id int REFERENCES $parent (id) ON DELETE CASCADE, a int CHECK (a > 0), b int,
            total int ${isLegacy ? '' : 'GENERATED ALWAYS AS (a + b) STORED'}, during int4range, CONSTRAINT no_overlap EXCLUDE USING gist (during WITH &&))`,
         'CREATE TABLE $"Odd ""name" ("a b" int, "Order" text)',
         'CREATE INDEX "by A" ON $"Odd ""name" ("a b" DESC NULLS LAST, lower("Order") text_pattern_ops) WHERE "a b" > 3',
         'CREATE INDEX covering ON $child (a) INCLUDE (b)',
         'CREATE INDEX ON $child USING hash (b)',
         'COMMENT ON TABLE $parent IS \'the parents\'',
         'COMMENT ON COLUMN $parent.name IS \'it\'\'s the name\'',
         'CREATE VIEW $v AS SELECT id, name, m FROM $parent WHERE name <> \'x  y\'',
         'CREATE VIEW $v_of_v AS SELECT count(*) AS n FROM $v',
         'CREATE MATERIALIZED VIEW $mv AS SELECT id, name FROM $parent',
         'CREATE UNIQUE INDEX mv_id ON $mv (id)',
         'CREATE FUNCTION $f (a int, m $mood DEFAULT \'ok\') RETURNS SETOF $parent LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN\n   -- comment\n   RETURN QUERY SELECT * FROM parent; END $$',
         'CREATE FUNCTION $f (a text) RETURNS text LANGUAGE sql AS $$ SELECT a $$',
         'CREATE FUNCTION $plus (a int, b int) RETURNS int LANGUAGE sql AS $$ SELECT a + b $$',
         'CREATE AGGREGATE $total (int) (SFUNC = $plus, STYPE = int, INITCOND = \'0\')',
         'CREATE PROCEDURE $p () LANGUAGE plpgsql AS $$ BEGIN NULL; END $$',
         'CREATE FUNCTION $trf () RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$',
         'CREATE TRIGGER tr BEFORE INSERT OR UPDATE OF a ON $child FOR EACH ROW WHEN (NEW.a > 1) EXECUTE PROCEDURE $trf()',
         'CREATE TRIGGER tr BEFORE INSERT ON $parent FOR EACH ROW EXECUTE PROCEDURE $trf()'
      ],
      both: ['CREATE TABLE $computed (id int DEFAULT @twice(4), CHECK (@twice(id) > 0))'],
      badlyCopied: ['CREATE FUNCTION $twice (a int) RETURNS int LANGUAGE sql IMMUTABLE AS $$ SELECT a * 2 $$', 'CREATE TABLE $computed (id int DEFAULT @twice(4))'],
      changes: [
         'ALTER TABLE $parent ADD extra int, DROP COLUMN calc, ALTER num TYPE bigint, DROP CONSTRAINT uq_name',
         'ALTER TABLE $child DROP CONSTRAINT child_parent_id_fkey',
         'CREATE TABLE $only_there (id int)',
         'DROP VIEW $v_of_v',
         'DROP FUNCTION $f (text)',
         'DROP TRIGGER tr ON $parent',
         'ALTER TYPE $mood ADD VALUE \'new\''
      ],
      expected: [
         'table parent change losesData', '  column num change mayFail type', '  column calc create safe', '  column extra drop losesData', '  index uq_name create mayFail',
         'table child change mayFail', '  foreign child_parent_id_fkey create mayFail',
         'table only_there drop losesData', 'type mood change mayFail definition', 'function f create safe', 'view v_of_v create safe', 'trigger tr create safe'
      ]
   },
   mssql: {
      setup: [
         `CREATE TABLE $parent (id int IDENTITY(5,2) PRIMARY KEY, name nvarchar(50) COLLATE Latin1_General_BIN DEFAULT N'it''s', price decimal(10,2) NOT NULL DEFAULT 0, big varchar(max),
            created datetime2(3) DEFAULT sysdatetime(), utc datetime DEFAULT getutcdate(), CONSTRAINT uq_name UNIQUE (name, price))`,
         'CREATE TABLE $child (id int PRIMARY KEY, parent_id int REFERENCES $parent (id) ON DELETE CASCADE, a int CHECK (a > 0), b int, total AS (a + b) PERSISTED, CONSTRAINT named CHECK (b <> 7))',
         'CREATE TABLE $[Odd ]]name] ([a b] int, [order] nvarchar(20))',
         'CREATE INDEX [by A] ON $[Odd ]]name] ([a b]) WHERE [a b] > 3',
         'CREATE TABLE $heap (id int PRIMARY KEY NONCLUSTERED, a int, b int, c int, CONSTRAINT uq_heap UNIQUE (b DESC, id))',
         'CREATE CLUSTERED INDEX ordered ON $heap (c, id DESC)',
         'CREATE INDEX covering ON $heap (a DESC) INCLUDE (c, b)',
         'CREATE UNIQUE INDEX uq_covering ON $heap (id, a) INCLUDE (b)',
         'CREATE TABLE $sorted (id int PRIMARY KEY NONCLUSTERED, a int UNIQUE CLUSTERED)',
         'CREATE TABLE $newest (day date, n int, PRIMARY KEY (day DESC, n))',
         'CREATE FUNCTION $f (@a int) RETURNS int AS BEGIN RETURN @a * 2 END',
         'CREATE PROCEDURE $p @a int = 3 AS\n-- comment\nSELECT @a AS n',
         'CREATE TRIGGER $tr ON $child AFTER INSERT AS SET NOCOUNT ON'
      ],
      both: [
         'CREATE VIEW $v AS SELECT id, name FROM $parent WHERE name <> \'x  y\'',
         'CREATE VIEW $v_of_v AS SELECT COUNT(*) AS n FROM $v',
         'CREATE TYPE $code FROM varchar(10) NOT NULL',
         'CREATE SEQUENCE $free AS int START WITH 10 INCREMENT BY 5',
         'CREATE TABLE $typed (c $code, num int DEFAULT (NEXT VALUE FOR $free), id uniqueidentifier ROWGUIDCOL DEFAULT newid(), s int SPARSE)',
         'CREATE SYNONYM $syn FOR sys.objects',
         'CREATE VIEW $stored WITH SCHEMABINDING AS SELECT c, COUNT_BIG(*) AS n FROM $typed GROUP BY c',
         'CREATE UNIQUE CLUSTERED INDEX ix_stored ON $stored (c)',
         'DISABLE TRIGGER $tr ON $child'
      ],
      changes: [
         'ALTER TABLE $parent ADD extra int',
         'ALTER TABLE $parent DROP COLUMN big',
         'ALTER TABLE $parent DROP CONSTRAINT uq_name',
         'ALTER TABLE $parent ALTER COLUMN name nvarchar(80) COLLATE Latin1_General_BIN',
         'ALTER TABLE $child DROP CONSTRAINT named',
         'CREATE TABLE $only_there (id int)',
         'DROP VIEW $v_of_v',
         'DROP FUNCTION $f'
      ],
      expected: [
         'table parent change losesData', '  column name change mayFail type', '  column big create safe', '  column extra drop losesData', '  index uq_name create mayFail',
         'table child change mayFail', '  check named create mayFail',
         'table only_there drop losesData', 'function f create safe', 'view v_of_v create safe'
      ]
   },
   sqlite: {
      setup: [
         `CREATE TABLE parent (id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(50) COLLATE NOCASE DEFAULT 'it''s', price DECIMAL(10,2) NOT NULL DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP,
            calc INT DEFAULT (1 + 2), CONSTRAINT uq_name UNIQUE (name, price))`,
         `CREATE TABLE child (id INT PRIMARY KEY, -- the , "id"
            parent_id INTEGER REFERENCES parent ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, a INT CONSTRAINT positive CHECK (a > 0), b INT, total INT GENERATED ALWAYS AS (a + b) STORED, CHECK (b <> 7)) WITHOUT ROWID`,
         'CREATE TABLE "Odd ""name" ("a b" INT, [order] TEXT) STRICT',
         'CREATE INDEX "by A" ON "Odd ""name" ("a b" DESC, lower("order")) WHERE "a b" > 3',
         'CREATE VIEW v AS SELECT id, name FROM parent WHERE name <> \'x  y\'',
         'CREATE VIEW v_of_v AS SELECT COUNT(*) AS n FROM v',
         'CREATE TRIGGER tr AFTER INSERT ON child BEGIN UPDATE parent SET name = \'t\' WHERE id = NEW.parent_id; END'
      ],
      changes: [
         'ALTER TABLE parent ADD extra INT',
         'ALTER TABLE parent DROP COLUMN calc',
         'CREATE TABLE only_there (id INT)',
         'DROP INDEX "by A"',
         'DROP VIEW v_of_v'
      ],
      expected: [
         'table parent change losesData', '  column calc create safe', '  column extra drop losesData',
         'table Odd "name change safe', '  index by A create safe',
         'table only_there drop losesData', 'view v_of_v create safe'
      ]
   },
   duckdb: {
      setup: [
         'CREATE TYPE $mood AS ENUM (\'ok\', \'it\'\'s bad\')',
         'CREATE SEQUENCE $free INCREMENT 5 START 10',
         `CREATE TABLE $parent (id INTEGER PRIMARY KEY, name VARCHAR DEFAULT 'it''s' COLLATE NOCASE, price DECIMAL(10,2) NOT NULL DEFAULT 0, m $mood, info STRUCT(a INTEGER, b VARCHAR[]),
            created TIMESTAMP DEFAULT current_timestamp, num INTEGER DEFAULT nextval('@free'), UNIQUE (name, price))`,
         'CREATE TABLE $child (id INTEGER, parent_id INTEGER REFERENCES $parent (id), a INTEGER CHECK (a > 0), b INTEGER, total INTEGER GENERATED ALWAYS AS (a + b))',
         'CREATE TABLE $"Odd ""name" ("a b" INTEGER, "order" VARCHAR)',
         'CREATE INDEX "by A" ON $"Odd ""name" ("a b", lower("order"))',
         'COMMENT ON TABLE $parent IS \'the parents\'',
         'COMMENT ON COLUMN $parent.name IS \'it\'\'s the name\'',
         'CREATE VIEW v AS SELECT id, name FROM parent WHERE name <> \'x  y\'',
         'CREATE VIEW v_of_v AS SELECT COUNT(*) AS n FROM v',
         'CREATE MACRO $f(a, b := 5) AS a * b',
         'CREATE MACRO $ft(a) AS TABLE SELECT a AS n'
      ],
      changes: [
         'ALTER TABLE $"Odd ""name" ADD extra INTEGER',
         'CREATE TABLE $only_there (id INTEGER)',
         'DROP VIEW $v_of_v',
         'DROP MACRO $f'
      ],
      expected: [
         'table Odd "name change losesData', '  column extra drop losesData',
         'table only_there drop losesData', 'function f create safe', 'view v_of_v create safe'
      ]
   },
   firebird: {
      setup: [
         'CREATE DOMAIN D_NAME AS VARCHAR(50) DEFAULT \'it\'\'s\' CHECK (VALUE <> \'\')',
         'CREATE SEQUENCE SEQ_A START WITH 10 INCREMENT BY 5',
         'CREATE EXCEPTION E_BAD \'it\'\'s bad\'',
         `CREATE TABLE "parent" (ID INTEGER NOT NULL PRIMARY KEY, NAME D_NAME, PRICE NUMERIC(10,2) DEFAULT 0 NOT NULL, CREATED TIMESTAMP DEFAULT CURRENT_TIMESTAMP, BIG BLOB SUB_TYPE TEXT,
            C CHAR(3) CHARACTER SET WIN1252 COLLATE WIN_PTBR, CONSTRAINT UQ_NAME UNIQUE (NAME, PRICE))`,
         `CREATE TABLE "child" ("id" INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, "parent_id" INTEGER REFERENCES "parent" (ID) ON DELETE CASCADE, A INTEGER CHECK (A > 0), B INTEGER,
            TOTAL COMPUTED BY (A + B), CONSTRAINT NAMED CHECK (B <> 7))`,
         'CREATE TABLE "Odd ""name" ("a b" INTEGER, "order" VARCHAR(20))',
         'CREATE DESCENDING INDEX "by A" ON "Odd ""name" ("a b", "order")',
         'CREATE INDEX "by up" ON "Odd ""name" COMPUTED BY (UPPER("order"))',
         'COMMENT ON TABLE "parent" IS \'the parents\'',
         'CREATE VIEW "v" (ID, "the name") AS SELECT ID, NAME FROM "parent" WHERE NAME <> \'x  y\'',
         'CREATE VIEW "v_of_v" AS SELECT COUNT(*) AS N FROM "v"',
         'CREATE PROCEDURE "p" (A INTEGER, B D_NAME = \'x\') RETURNS (N INTEGER) AS BEGIN\n   -- comment\n   N = 8; SUSPEND; END',
         'CREATE TRIGGER "tr" FOR "child" INACTIVE BEFORE INSERT OR UPDATE POSITION 3 AS BEGIN NEW.A = 1; END'
      ],
      changes: [
         'ALTER TABLE "parent" ADD EXTRA INTEGER, DROP BIG, DROP CONSTRAINT UQ_NAME',
         'ALTER TABLE "child" DROP CONSTRAINT NAMED',
         'CREATE TABLE "only_there" (ID INTEGER)',
         'DROP VIEW "v_of_v"',
         'DROP PROCEDURE "p"'
      ],
      expected: [
         'table parent change losesData', '  column BIG create safe', '  column EXTRA drop losesData', '  index UQ_NAME create mayFail',
         'table child change mayFail', '  check NAMED create mayFail',
         'table only_there drop losesData', 'procedure p create safe', 'view v_of_v create safe'
      ]
   }
};

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} comparison`, () => {
      const scenario = scenarios[engine.name];
      const isBare = ['firebird', 'sqlite'].includes(engine.name);
      let source: Place;
      let target: Place;

      const run = async (place: Place, statements: string[]) => {
         for (const sql of statements) {
            await place.client.raw(sql
               .replace(/(?<!\$)\$(?=[a-z"`[])/gi, () => isBare ? '' : `${place.client.dialect.quoteIdentifier(place.schema)}.`)
               .replace(/@(?=free|twice)/g, () => `${place.schema}.`), { split: false, ...(engine.name === 'duckdb' ? { schema: place.schema } : {}) });
         }
      };
      const compare = (from = source, to = target, options = {}) =>
         compareConnections(from.client, to.client, { schema: from.schema, targetSchema: to.schema, options }, { tabUids: ['compare-1', 'compare-2'] });

      beforeAll(async () => {
         source = await openPlace(engine, SRC);
         target = await openPlace(engine, DST);
         await source.reset();
         await target.reset();
         await run(source, scenario.setup);
         expect(await copy(source, target)).toMatchObject({ type: 'end', error: undefined });
         for (const place of [source, target]) await run(place, scenario.both ?? []);
      });
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('a copy has no differences', async () => {
         const diff = await compare();
         expect(diff.objects.flatMap(({ name, changes, properties }) => [...changes, ...properties].map(change => ({ in: name, ...change })))).toEqual([]);
         expect(describeDiff(diff)).toEqual([]);
         expect(diff.ignored).toEqual({ columnOrder: 0, comments: 0, collation: 0, definer: 0, tableOptions: 0 });

         const structure = (await source.client.getStructure(new Set([source.schema]))).find(({ name }: { name: string }) => name === source.schema);
         expect(diff.objects.filter(({ type }) => type === 'table').map(({ name }) => name).sort())
            .toEqual(structure.tables.filter(({ type }: { type: string }) => type === 'table').map(({ name }: { name: string }) => name).sort());
      });

      it('tells what was changed in the destination', async () => {
         await run(target, scenario.changes);
         const lines = describeDiff(await compare());
         expect(lines.sort()).toEqual([...scenario.expected].sort());
      });

      it('answers the opposite the other way round', async () => {
         const lines = describeDiff(await compare(target, source)).filter(line => / (?:create|drop) /.test(line)).map(line => line.replace(/ (create|drop) .*/, ' $1'));
         const opposite = { create: 'drop', drop: 'create' };
         expect(lines.sort()).toEqual(scenario.expected.filter(line => / (?:create|drop) /.test(line))
            .map(line => line.replace(/ (create|drop) .*/, (_, status: 'create' | 'drop') => ` ${opposite[status]}`)).sort());
      });

      it('stops when it\'s cancelled, and refuses a schema that isn\'t there', async () => {
         const controller = new AbortController();
         const steps: number[] = [];
         await expect(compareConnections(source.client, target.client, { schema: source.schema, targetSchema: target.schema }, {
            tabUids: ['compare-1', 'compare-2'],
            signal: controller.signal,
            onProgress: ({ done, total }) => {
               steps.push(done / total);
               controller.abort();
            }
         })).rejects.toThrow();
         expect(steps.length).toBeLessThanOrEqual(2);
         await expect(compare({ ...source, schema: 'it_missing' })).rejects.toThrow('doesn\'t exist');
         await expect(compare(source, source)).rejects.toThrow('are the same');
      });

      if (scenario.badlyCopied) {
         it.fails('what the exporter doesn\'t write well yet is the same in the copy', async () => {
            await source.reset();
            await target.reset();
            await run(source, scenario.badlyCopied);
            expect(await copy(source, target)).toMatchObject({ type: 'end', error: undefined });
            expect(describeDiff(await compare())).toEqual([]);
         });
      }
   });
}

const pg = getTestEngines().find(({ name }) => name === 'pg');
if (pg) {
   it('pg: a view on the table of another schema is not one on its own, an extension can be anywhere', async () => {
      const source = await openPlace(pg, SRC);
      const target = await openPlace(pg, DST);
      try {
         await source.reset();
         await target.reset();
         const { client } = source;
         await client.raw('CREATE EXTENSION IF NOT EXISTS citext SCHEMA public');
         for (const schema of [SRC, DST]) {
            await client.raw(`CREATE TABLE ${schema}.t (id int, c public.citext CHECK (c <> 'x'))`);
            await client.raw(`CREATE VIEW ${schema}.own AS SELECT id FROM ${schema}.t WHERE c = 'a'`);
            await client.raw(`CREATE VIEW ${schema}.wrong AS SELECT id FROM ${SRC}.t`);
         }
         // The schema in use would hide it, if the names were written as it sees them
         await client.use(SRC);
         expect(describeDiff(await compareConnections(client, target.client, { schema: SRC, targetSchema: DST }, { tabUids: ['1', '2'] }))).toEqual(['view wrong change safe definition']);
      }
      finally {
         await target.close();
         await source.close();
      }
   });
}

const [my, maria] = ['mysql', 'maria'].map(name => getTestEngines().find(engine => engine.name === name));
if (my && maria) {
   it('MySQL and MariaDB: the same script gives the same schema', async () => {
      const source = await openPlace(my, SRC);
      const target = await openPlace(maria, DST);
      try {
         for (const place of [source, target]) {
            await place.reset();
            for (const sql of scenarios.maria.setup) await place.client.raw(sql.replace(/\$(?=[a-z`])/gi, () => `\`${place.schema}\`.`), { split: false });
         }
         const diff = await compareConnections(source.client, target.client, { schema: SRC, targetSchema: DST }, { tabUids: ['1', '2'] });
         // MySQL 5.7 has no checks, and in MariaDB 10.3 a JSON column is just a text
         expect(describeDiff(diff)).toEqual(isLegacy
            ? ['table child change safe', '  check positive drop safe', 'table parent change losesData', '  column doc change losesData type']
            : []);
      }
      finally {
         await target.close();
         await source.close();
      }
   });
}
