/** Two versions of a schema with rows, where each change has something else on it */
import { ColumnFill, DiffRename } from 'common/interfaces/schemaDiff';
import { getTestProfile } from 'common/libs/testConnections';

import { EngineName } from './engines';

const isLegacy = getTestProfile() === 'legacy';

export interface MigrationCase {
   /** The destination, with its rows */
   before: string[];
   /** The source */
   after: string[];
   renames?: DiffRename[];
   /** By `labelOf()` */
   fills?: Record<string, ColumnFill>;
   /** Queries on the destination after the script, with their rows. `$` is the schema */
   rows: [string, unknown[][]][];
}

const column = (table: string, from: string, to: string): DiffRename => ({ kind: 'column', table, from, to });

const mysql: MigrationCase = {
   before: [
      'CREATE TABLE $parent (id INT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(20) NOT NULL, boss INT, `old name` INT, amount INT, next INT GENERATED ALWAYS AS (`old name` + 1) VIRTUAL, UNIQUE KEY uq (code), KEY by_amount (amount), KEY by_next (next), CONSTRAINT self FOREIGN KEY (boss) REFERENCES parent (id), CONSTRAINT high CHECK (`old name` > 0))',
      'CREATE TABLE $child (id INT PRIMARY KEY, parent_id INT, code VARCHAR(20), num INT, twice INT GENERATED ALWAYS AS (num * 2) VIRTUAL, KEY by_twice (twice), CONSTRAINT to_parent FOREIGN KEY (parent_id) REFERENCES parent (id), CONSTRAINT to_code FOREIGN KEY (code) REFERENCES parent (code))',
      'CREATE TABLE $lang (id INT, lang CHAR(2), txt VARCHAR(20), PRIMARY KEY (id))',
      'CREATE TABLE $uses (id INT, CONSTRAINT to_lang FOREIGN KEY (id) REFERENCES lang (id))',
      'CREATE TABLE $a (id INT PRIMARY KEY, b_id INT)',
      'CREATE TABLE $b (id INT PRIMARY KEY, a_id INT, CONSTRAINT to_a FOREIGN KEY (a_id) REFERENCES a (id))',
      'ALTER TABLE $a ADD CONSTRAINT to_b FOREIGN KEY (b_id) REFERENCES b (id)',
      'CREATE TABLE $`order` (`select` INT, note VARCHAR(20) CHARACTER SET latin1)',
      'CREATE VIEW $v AS SELECT id, amount FROM $parent',
      'CREATE VIEW $w AS SELECT amount FROM $v',
      'CREATE TRIGGER $tr BEFORE INSERT ON $child FOR EACH ROW SET NEW.num = 1',
      'INSERT INTO $parent (id, code, boss, `old name`, amount) VALUES (1, \'x\', NULL, 5, 10), (2, \'y\', 1, 6, 20)',
      'INSERT INTO $child (id, parent_id, code, num) VALUES (1, 2, \'y\', 7)',
      'INSERT INTO $lang VALUES (1, \'it\', \'uno\')',
      'INSERT INTO $uses VALUES (1)',
      'INSERT INTO $`order` VALUES (3, \'è\')'
   ],
   after: [
      'CREATE TABLE $parent (id BIGINT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(40) NOT NULL, boss BIGINT, `new ``name` INT, next INT GENERATED ALWAYS AS (`new ``name` + 1) VIRTUAL, amount DECIMAL(12,2) NOT NULL DEFAULT 1, added VARCHAR(10) NOT NULL, optional INT NOT NULL, doc TEXT, UNIQUE KEY uq (code, amount), UNIQUE KEY uq_code (code), KEY by_amount (amount, id), KEY by_next (next), CONSTRAINT self FOREIGN KEY (boss) REFERENCES parent (id) ON DELETE CASCADE, CONSTRAINT high CHECK (`new ``name` > 0))',
      'CREATE TABLE $child (id INT PRIMARY KEY, parent_id BIGINT, code VARCHAR(40), num BIGINT, twice BIGINT GENERATED ALWAYS AS (num * 2) STORED, KEY by_twice (twice), CONSTRAINT to_parent FOREIGN KEY (parent_id) REFERENCES parent (id), CONSTRAINT to_code FOREIGN KEY (code) REFERENCES parent (code))',
      'CREATE TABLE $lang (id INT, lang CHAR(2), txt VARCHAR(20), PRIMARY KEY (id, lang))',
      'CREATE TABLE $uses_it (id INT, lang CHAR(2), CONSTRAINT to_lang FOREIGN KEY (id, lang) REFERENCES lang (id, lang))',
      'CREATE TABLE $a (id INT PRIMARY KEY, b_id INT)',
      'CREATE TABLE $b (id INT PRIMARY KEY, a_id INT)',
      'CREATE TABLE $c (id INT PRIMARY KEY, d_id INT)',
      'CREATE TABLE $d (id INT PRIMARY KEY, c_id INT, CONSTRAINT to_c FOREIGN KEY (c_id) REFERENCES c (id))',
      'ALTER TABLE $c ADD CONSTRAINT to_d FOREIGN KEY (d_id) REFERENCES d (id)',
      'CREATE TABLE $`order` (`select` INT, `from` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, note VARCHAR(20) CHARACTER SET latin1, `it\'s` VARCHAR(20) DEFAULT \'it\'\'s\')',
      'CREATE FUNCTION $f (x INT) RETURNS INT DETERMINISTIC RETURN x + 1',
      'CREATE VIEW $v AS SELECT id, amount, added FROM $parent',
      'CREATE VIEW $w AS SELECT added, $f(1) AS n FROM $v',
      'CREATE VIEW $first_by_name AS SELECT added FROM $w',
      'CREATE TRIGGER $tr BEFORE INSERT ON $child FOR EACH ROW BEGIN\n   -- a; comment\n   SET NEW.num = 2;\n   SET NEW.id = NEW.id + 1;\nEND',
      'CREATE TRIGGER $tr_z BEFORE INSERT ON $child FOR EACH ROW SET NEW.num = NEW.num * 2',
      'CREATE TRIGGER $tr_b BEFORE INSERT ON $child FOR EACH ROW SET NEW.num = NEW.num + 1',
      'CREATE EVENT $ev ON SCHEDULE EVERY 1 DAY STARTS \'2035-01-01 00:00:00\' DISABLE COMMENT \'it\'\'s\' DO BEGIN SELECT 1; SELECT 2; END'
   ],
   renames: [column('parent', 'old name', 'new `name'), { kind: 'table', from: 'uses', to: 'uses_it' }],
   fills: { 'table parent column create added': { value: '\'fi;ll\'' }, 'table parent column create optional': { value: 'amount + 1' }, 'table uses_it column create lang': { value: '\'it\'' } },
   rows: [
      ['SELECT id, code, boss, `new ``name`, amount, added, optional FROM $parent ORDER BY id', [['1', 'x', null, 5, '10.00', 'fi;ll', 11], ['2', 'y', '1', 6, '20.00', 'fi;ll', 21]]],
      ['SELECT id, parent_id, code, twice FROM $child', [[1, '2', 'y', '2']]],
      ['SELECT id FROM $uses_it', [[1]]],
      ['SELECT note FROM $`order`', [['è']]]
   ]
};

const maria: MigrationCase = {
   ...mysql,
   before: [...mysql.before, 'CREATE TABLE $own (a INT CHECK (a > 0), b INT CHECK (b > 0), c INT CHECK (c > 0), j LONGTEXT)', 'CREATE SEQUENCE $s START WITH 5', 'INSERT INTO $own VALUES (1, 2, 3, \'{}\')'],
   after: [...mysql.after, 'CREATE TABLE $own (a BIGINT CHECK (a > 0), b INT, c INT CHECK (c > 1), j JSON)', 'CREATE SEQUENCE $s START WITH 5 INCREMENT BY 2'],
   rows: [...mysql.rows, ['SELECT a, b, c, CONCAT(j) AS j FROM $own', [['1', 2, 3, '{}']]]]
};

export const migrationCases: Partial<Record<EngineName, MigrationCase>> = {
   mysql,
   maria,
   pg: {
      before: [
         'CREATE TYPE $mood AS ENUM (\'ok\', \'bad\', \'gone\')',
         'CREATE TYPE $level AS ENUM (\'b\', \'d\')',
         'CREATE DOMAIN $positive AS int CHECK (VALUE > 0)',
         'CREATE SEQUENCE $free',
         'CREATE FUNCTION $calc (a int) RETURNS int LANGUAGE sql IMMUTABLE AS $$ SELECT a $$',
         'CREATE TABLE $parent (id int PRIMARY KEY, code varchar(20) NOT NULL, boss int REFERENCES $parent (id), old int CHECK (old > 0), amount int, m $mood NOT NULL DEFAULT \'ok\', ms $mood[] DEFAULT \'{ok}\', l $level, p $positive DEFAULT 3, CONSTRAINT uq UNIQUE (code))',
         'CREATE INDEX by_amount ON $parent (amount)',
         'CREATE TABLE $child (id serial PRIMARY KEY, parent_id int REFERENCES $parent (id), code varchar(20) REFERENCES $parent (code), num int, numbered int, dropped serial)',
         'CREATE TABLE $lang (id int PRIMARY KEY, lang char(2) NOT NULL)',
         'CREATE TABLE $uses (id int REFERENCES $lang (id))',
         'CREATE TABLE $"Order" ("select" int, "a b" text)',
         'CREATE VIEW $v AS SELECT id, amount, m, $calc(1) AS one FROM $parent',
         'CREATE VIEW $w AS SELECT amount FROM $v WHERE m = \'ok\'',
         'CREATE VIEW $kept AS SELECT max(amount) AS top FROM $parent',
         'COMMENT ON VIEW $kept IS \'kept as it is\'',
         'CREATE VIEW $on_kept AS SELECT top FROM $kept',
         'CREATE MATERIALIZED VIEW $mv AS SELECT id, amount FROM $parent',
         'CREATE UNIQUE INDEX mv_id ON $mv (id)',
         'CREATE FUNCTION $trf () RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$',
         'CREATE TRIGGER tr BEFORE UPDATE OF amount ON $parent FOR EACH ROW WHEN (NEW.amount > 1) EXECUTE PROCEDURE $trf()',
         'INSERT INTO $parent (id, code, boss, old, amount, l) VALUES (1, \'x\', NULL, 5, 10, \'b\'), (2, \'y\', 1, 6, 20, \'d\')',
         'INSERT INTO $child (parent_id, code, num, numbered) VALUES (2, \'y\', 7, 40)',
         'INSERT INTO $lang VALUES (1, \'it\')',
         'INSERT INTO $uses VALUES (1)'
      ],
      after: [
         'CREATE TYPE $mood AS ENUM (\'ok\', \'bad\')',
         'CREATE TYPE $level AS ENUM (\'a\', \'b\', \'c\', \'d\', \'e\')',
         'CREATE DOMAIN $positive AS int DEFAULT 2 CHECK (VALUE > 1)',
         'CREATE SEQUENCE $free INCREMENT 5 CYCLE',
         'CREATE FUNCTION $calc (a int) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$ SELECT a::bigint $$',
         'CREATE FUNCTION $code_of (a int) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT \'c\' || a $$',
         `CREATE TABLE $parent (id bigint PRIMARY KEY, code varchar(40) NOT NULL, boss bigint REFERENCES $parent (id) ON DELETE CASCADE, "new ""name" int CHECK ("new ""name" > 0), amount numeric(12,2) NOT NULL DEFAULT 1, m $mood NOT NULL DEFAULT 'bad', ms $mood[] DEFAULT '{ok}',
            l $level DEFAULT 'c', p $positive DEFAULT 3, added text NOT NULL, computed text NOT NULL, ${isLegacy ? 'twice int, ' : 'twice numeric GENERATED ALWAYS AS (amount * 2) STORED, '}CONSTRAINT uq UNIQUE (code), CONSTRAINT uq2 UNIQUE (code, amount) DEFERRABLE)`,
         'CREATE UNIQUE INDEX by_amount ON $parent (amount DESC) WHERE amount > 0',
         'CREATE TABLE $child (id int GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, parent_id bigint REFERENCES $parent (id), code varchar(40) REFERENCES $parent (code), num text, numbered serial, dropped int NOT NULL)',
         'CREATE TABLE $lang (id int, lang char(2) NOT NULL, PRIMARY KEY (id, lang))',
         'CREATE TABLE $uses_it (id int, lang char(2) NOT NULL, FOREIGN KEY (id, lang) REFERENCES $lang (id, lang))',
         'CREATE TABLE $"Order" ("select" int, "a b" text DEFAULT \'it\'\'s\', c text DEFAULT $code_of(1))',
         'CREATE TABLE $c (id int PRIMARY KEY, d_id int)',
         'CREATE TABLE $d (id int PRIMARY KEY, c_id int REFERENCES $c (id))',
         'ALTER TABLE $c ADD FOREIGN KEY (d_id) REFERENCES $d (id)',
         'CREATE VIEW $v AS SELECT id, amount, m, $calc(1) AS one FROM $parent',
         'CREATE VIEW $w AS SELECT amount, one FROM $v WHERE m = \'ok\'',
         'CREATE VIEW $a_first AS SELECT one FROM $w',
         'CREATE VIEW $kept AS SELECT max(amount) AS top FROM $parent',
         'COMMENT ON VIEW $kept IS \'kept as it is\'',
         'CREATE VIEW $on_kept AS SELECT top FROM $kept',
         'CREATE MATERIALIZED VIEW $mv AS SELECT id, amount FROM $parent',
         'CREATE UNIQUE INDEX mv_id ON $mv (id)',
         'CREATE FUNCTION $rows () RETURNS SETOF $kept LANGUAGE sql AS $$ SELECT * FROM $kept $$',
         'CREATE FUNCTION $trf () RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN\n   -- a; comment\n   RETURN NEW; END $$',
         'CREATE TRIGGER tr BEFORE UPDATE OF amount ON $parent FOR EACH ROW WHEN (NEW.amount > 1) EXECUTE PROCEDURE $trf()',
         'ALTER TABLE $parent DISABLE TRIGGER tr'
      ],
      renames: [column('parent', 'old', 'new "name'), { kind: 'table', from: 'uses', to: 'uses_it' }],
      fills: { 'table parent column create added': { value: '\'fi;ll\'' }, 'table parent column create computed': { value: 'code || id' }, 'table uses_it column create lang': { value: '\'it\'' } },
      rows: [
         ['SELECT id::text, code, boss::text, "new ""name", amount::text, m::text, l::text, added, computed FROM $parent ORDER BY id', [['1', 'x', null, 5, '10.00', 'ok', 'b', 'fi;ll', 'x1'], ['2', 'y', '1', 6, '20.00', 'ok', 'd', 'fi;ll', 'y2']]],
         ['INSERT INTO $child (parent_id, dropped) VALUES (1, 9) RETURNING id, numbered', [[2, 41]]],
         ['SELECT num FROM $child WHERE id = 1', [['7']]],
         ['SELECT * FROM $uses_it', [[1, 'it']]]
      ]
   },
   mssql: {
      before: [
         'CREATE TYPE $code FROM varchar(10)',
         'CREATE SEQUENCE $free AS int START WITH 1',
         'CREATE PROCEDURE $typed (@a $code) AS SELECT @a',
         'CREATE TABLE $typed_rows (a $code, b int, CONSTRAINT by_code UNIQUE (a))',
         'INSERT INTO $typed_rows VALUES (\'z\', 1)',
         'CREATE TABLE $parent (id int IDENTITY PRIMARY KEY, code varchar(20) NOT NULL, boss int REFERENCES $parent (id), old int CHECK (old > 0), amount int DEFAULT 3, twice AS (amount * 2), next AS (old + 1), small varchar(5) DEFAULT \'a\', CONSTRAINT uq UNIQUE (code))',
         'CREATE INDEX by_amount ON $parent (amount) INCLUDE (code)',
         'CREATE INDEX by_old ON $parent (code) WHERE old > 3',
         'CREATE INDEX by_twice ON $parent (twice)',
         'CREATE INDEX by_next ON $parent (next)',
         'CREATE INDEX by_small ON $parent (small)',
         'CREATE TABLE $child (id int PRIMARY KEY, parent_id int REFERENCES $parent (id), code varchar(20) CONSTRAINT to_code REFERENCES $parent (code))',
         'CREATE TABLE $lang (id int PRIMARY KEY, lang char(2) NOT NULL)',
         'CREATE TABLE $uses (id int REFERENCES $lang (id))',
         'CREATE TABLE $[order] ([select] int)',
         'CREATE VIEW $v AS SELECT id, amount FROM $parent',
         'CREATE VIEW $w AS SELECT amount FROM $v',
         'CREATE VIEW $bound WITH SCHEMABINDING AS SELECT id, amount FROM $parent',
         'CREATE UNIQUE CLUSTERED INDEX ix_bound ON $bound (id)',
         'CREATE TRIGGER $tr ON $child AFTER INSERT AS SET NOCOUNT ON',
         'INSERT INTO $parent (code, boss, old, amount) VALUES (\'x\', NULL, 5, 10), (\'y\', 1, 6, 20)',
         'INSERT INTO $child VALUES (1, 2, \'y\')',
         'INSERT INTO $lang VALUES (1, \'it\')',
         'INSERT INTO $uses VALUES (1)'
      ],
      after: [
         'CREATE TYPE $code FROM varchar(20) NOT NULL',
         'CREATE SEQUENCE $free AS int START WITH 1 INCREMENT BY 5 CYCLE',
         'CREATE PROCEDURE $typed (@a $code) AS SELECT @a',
         'CREATE TABLE $typed_rows (a $code, b int, CONSTRAINT by_code UNIQUE (a))',
         'CREATE FUNCTION $calc (@a int) RETURNS int AS BEGIN RETURN @a * 2 END',
         `CREATE TABLE $parent (id bigint IDENTITY PRIMARY KEY, code varchar(40) NOT NULL, boss bigint REFERENCES $parent (id), [new ]]name] int CHECK ([new ]]name] > 0), amount decimal(12,2) NOT NULL DEFAULT 1, twice AS (amount * 2), next AS ([new ]]name] + 1), small varchar(9) DEFAULT 'a',
            added varchar(10) NOT NULL, computed varchar(60) NOT NULL, own $code, called int DEFAULT ($calc(3)), few int SPARSE, CONSTRAINT uq UNIQUE (code))`,
         'CREATE INDEX by_amount ON $parent (amount DESC) INCLUDE (code)',
         'CREATE INDEX by_old ON $parent (code) WHERE [new ]]name] > 3',
         'CREATE INDEX by_twice ON $parent (twice)',
         'CREATE INDEX by_next ON $parent (next)',
         'CREATE INDEX by_small ON $parent (small)',
         'CREATE TABLE $child (id int PRIMARY KEY NONCLUSTERED, parent_id bigint REFERENCES $parent (id), code varchar(40) CONSTRAINT to_code REFERENCES $parent (code) ON DELETE CASCADE)',
         'CREATE CLUSTERED INDEX ordered ON $child (parent_id)',
         'CREATE TABLE $lang (id int, lang char(2) NOT NULL, PRIMARY KEY (id, lang))',
         'CREATE TABLE $uses_it (id int, lang char(2) NOT NULL, FOREIGN KEY (id, lang) REFERENCES $lang (id, lang))',
         'CREATE TABLE $[order] ([select] int, [it\'s] nvarchar(20) DEFAULT N\'it\'\'s\')',
         'CREATE TABLE $c (id int PRIMARY KEY, d_id int)',
         'CREATE TABLE $d (id int PRIMARY KEY, c_id int REFERENCES $c (id))',
         'ALTER TABLE $c ADD FOREIGN KEY (d_id) REFERENCES $d (id)',
         'CREATE VIEW $v AS SELECT id, amount, added FROM $parent',
         'CREATE VIEW $w AS SELECT added FROM $v',
         'CREATE VIEW $a_first AS SELECT added FROM $w',
         'CREATE VIEW $bound WITH SCHEMABINDING AS SELECT id, amount FROM $parent',
         'CREATE UNIQUE CLUSTERED INDEX ix_bound ON $bound (id)',
         'CREATE TRIGGER $tr ON $child AFTER INSERT AS\n-- a; comment\nBEGIN SET NOCOUNT ON; SELECT 1; END',
         'DISABLE TRIGGER $tr ON $child'
      ],
      renames: [column('parent', 'old', 'new ]name'), { kind: 'table', from: 'uses', to: 'uses_it' }],
      fills: { 'table parent column create added': { value: '\'fi;ll\'' }, 'table parent column create computed': { value: 'CONCAT(code, id)' }, 'table parent column create own': { value: '\'o\'' }, 'table uses_it column create lang': { value: '\'it\'' } },
      rows: [
         ['SELECT CONVERT(int, id) AS id, code, CONVERT(int, boss) AS boss, [new ]]name], CONVERT(varchar(20), amount) AS amount, CONVERT(int, twice) AS twice, added, computed FROM $parent ORDER BY id', [[1, 'x', null, 5, '10.00', 20, 'fi;ll', 'x1'], [2, 'y', 1, 6, '20.00', 40, 'fi;ll', 'y2']]],
         ['SELECT * FROM $typed_rows', [['z', 1]]],
         ['SELECT CONVERT(int, parent_id) AS id, code FROM $child', [[2, 'y']]],
         ['SELECT * FROM $uses_it', [[1, 'it']]]
      ]
   }
};
