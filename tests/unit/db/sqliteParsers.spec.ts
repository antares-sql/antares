import { describe, expect, it } from 'vitest';

import { findAutoIncrementColumn, findRowidColumn, normalizeNumbers, parseGeneratedColumns, parseIndexWhere, parseTrigger, parseViewSelect } from '../../../src/main/libs/db/engines/sqlite/SQLiteParsers';

describe('SQLite parseTrigger', () => {
   it.each([
      ['backticks (as written by Antares)', 'CREATE TRIGGER `main`.`trg` BEFORE INSERT ON `products` FOR EACH ROW BEGIN SELECT 1; END'],
      ['double quotes', 'CREATE TRIGGER "trg" BEFORE INSERT ON "products" BEGIN SELECT 1; END'],
      ['brackets', 'CREATE TRIGGER [trg] BEFORE INSERT ON [products] BEGIN SELECT 1; END'],
      ['no quotes', 'CREATE TRIGGER trg BEFORE INSERT ON products BEGIN SELECT 1; END'],
      ['lowercase, newlines', 'create trigger trg\nbefore insert\non products\nfor each row\nbegin\n  select 1;\nend']
   ])('parses %s', (_label, statement) => {
      expect(parseTrigger(statement, 'trg')).toMatchObject({ name: 'trg', table: 'products', activation: 'BEFORE', event: 'INSERT' });
      expect(parseTrigger(statement, 'trg').sql).toMatch(/^begin[\s\S]*end$/i);
   });

   it('parses INSTEAD OF, UPDATE OF columns and WHEN', () => {
      const trigger = parseTrigger('CREATE TRIGGER t INSTEAD OF UPDATE OF a, b ON v FOR EACH ROW WHEN NEW.a > 0 BEGIN UPDATE x SET a = NEW.a; END', 't');
      expect(trigger).toEqual({ name: 't', table: 'v', activation: 'INSTEAD OF', event: 'UPDATE', sql: 'BEGIN UPDATE x SET a = NEW.a; END' });
   });

   it('defaults the timing to BEFORE (SQLite default)', () => {
      expect(parseTrigger('CREATE TRIGGER t DELETE ON x BEGIN SELECT 1; END', 't').activation).toBe('BEFORE');
   });

   it('reads table and event from the header, not from the body', () => {
      expect(parseTrigger('CREATE TRIGGER t AFTER DELETE ON "a" BEGIN INSERT INTO log SELECT * FROM b; END', 't'))
         .toMatchObject({ table: 'a', event: 'DELETE', activation: 'AFTER' });
   });
});

describe('SQLite parseViewSelect', () => {
   it('returns the SELECT of a view', () => {
      expect(parseViewSelect('CREATE VIEW cheap_products AS SELECT id, name FROM products')).toBe('SELECT id, name FROM products');
      expect(parseViewSelect('CREATE VIEW "has as in name" AS\nSELECT 1')).toBe('SELECT 1');
      expect(parseViewSelect('CREATE VIEW v (a, b) AS SELECT 1, 2')).toBe('SELECT 1, 2');
   });
});

describe('SQLite normalizeNumbers', () => {
   it('keeps safe integers as numbers and turns larger ones into exact strings', () => {
      const row = normalizeNumbers({
         small: 42n,
         negative: -7n,
         maxSafe: BigInt(Number.MAX_SAFE_INTEGER),
         steamId: 76561198012345679n,
         minInt64: -9223372036854775808n,
         real: 1.5,
         infinity: -Infinity,
         text: 'x',
         empty: null as null
      });

      expect(row).toEqual({
         small: 42,
         negative: -7,
         maxSafe: Number.MAX_SAFE_INTEGER,
         steamId: '76561198012345679',
         minInt64: '-9223372036854775808',
         real: 1.5,
         infinity: '-9e999',
         text: 'x',
         empty: null
      });
   });
});

describe('SQLite findAutoIncrementColumn', () => {
   const columns = [{ name: 'id', type: 'INTEGER', pk: 1 }, { name: 'name', type: 'TEXT', pk: 0 }];

   // #821: the AUTOINCREMENT of a table was lost after altering it
   it('finds the INTEGER PRIMARY KEY declared with AUTOINCREMENT', () => {
      expect(findAutoIncrementColumn('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)', columns)).toBe('id');
      expect(findAutoIncrementColumn('create table t (id integer primary key autoincrement, name text)', columns)).toBe('id');
   });

   it('ignores tables without AUTOINCREMENT and the keyword in strings or comments', () => {
      expect(findAutoIncrementColumn('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)', columns)).toBeNull();
      expect(findAutoIncrementColumn('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT DEFAULT \'AUTOINCREMENT\') -- AUTOINCREMENT', columns)).toBeNull();
      expect(findAutoIncrementColumn(undefined, columns)).toBeNull();
   });
});

describe('SQLite findRowidColumn', () => {
   const columns = [{ name: 'id', type: 'INTEGER', pk: 1 }, { name: 'name', type: 'TEXT', pk: 0 }];

   it('finds the INTEGER PRIMARY KEY, numbered by the database', () => {
      expect(findRowidColumn('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)', columns)).toBe('id');
   });

   it('ignores other keys, tables without rowid and views', () => {
      expect(findRowidColumn('CREATE TABLE t (id INT PRIMARY KEY)', [{ name: 'id', type: 'INT', pk: 1 }])).toBeNull();
      expect(findRowidColumn('CREATE TABLE t (a INTEGER, b INTEGER, PRIMARY KEY (a, b))', [{ name: 'a', type: 'INTEGER', pk: 1 }, { name: 'b', type: 'INTEGER', pk: 2 }])).toBeNull();
      expect(findRowidColumn('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT) WITHOUT ROWID', columns)).toBeNull();
      expect(findRowidColumn(undefined, columns)).toBeNull();
   });
});

describe('SQLite parseIndexWhere', () => {
   it.each([
      ['no WHERE', 'CREATE UNIQUE INDEX i ON t (a, b)', null],
      ['simple', 'CREATE UNIQUE INDEX i ON t (a) WHERE b IS NULL', 'b IS NULL'],
      ['lowercase, newlines', 'create index i on t(a)\nwhere\n  b > 0 and c in (1, 2)', 'b > 0 and c in (1, 2)'],
      ['parentheses in names', 'CREATE INDEX "i(x" ON [t(y] ("a)", lower(b)) WHERE "a)" <> \'(\'', '"a)" <> \'(\''],
      ['WHERE in a name', 'CREATE INDEX "where" ON "where" ("where")', null],
      ['comments', 'CREATE INDEX i /* ( */ ON t (a) -- )\nWHERE a = 1', 'a = 1'],
      ['no space before a parenthesis', 'CREATE INDEX i ON t (a) WHERE(a > 1)', '(a > 1)'],
      ['no space before a quoted name', 'CREATE INDEX i ON t (a) WHERE"a" > 1', '"a" > 1'],
      ['a comment right after WHERE', 'CREATE INDEX i ON t (a) WHERE/* x */a > 1', '/* x */a > 1'],
      ['WHERE in a comment', 'CREATE INDEX i ON t (a) /* WHERE b */ WHERE a > 1 ;\n', 'a > 1'],
      ['quoted text at the end', 'CREATE INDEX i ON t (a) WHERE a <> \'; \'', 'a <> \'; \'']
   ])('%s', (_label, statement, where) => {
      expect(parseIndexWhere(statement)).toBe(where);
   });

   it('takes no longer with many comments', () => {
      const start = performance.now();
      expect(parseIndexWhere(`CREATE INDEX i ON t (a) ${'/**/'.repeat(26)} WHERE(a > 1)`)).toBe('(a > 1)');
      expect(parseIndexWhere(`CREATE INDEX i ON t (a) /*${'*//*'.repeat(26)}*/`)).toBe(null);
      expect(performance.now() - start).toBeLessThan(100);
   });
});

describe('SQLite parseGeneratedColumns', () => {
   it('reads the expressions of generated columns, with nested and quoted parentheses', () => {
      const sql = `CREATE TABLE "t" (
         id INTEGER PRIMARY KEY,
         "full name" TEXT GENERATED ALWAYS AS (first || ' (' || last || ')') VIRTUAL,
         [len] INT AS (length(CAST(id AS TEXT))) STORED,
         note TEXT DEFAULT 'AS (x)', -- AS (comment)
         total REAL AS(price*(1+vat)),
         CHECK (CAST(id AS INT) > 0)
      )`;

      expect(parseGeneratedColumns(sql)).toEqual({
         'full name': 'first || \' (\' || last || \')\'',
         len: 'length(CAST(id AS TEXT))',
         total: 'price*(1+vat)'
      });
   });

   it('returns nothing for a missing statement', () => {
      expect(parseGeneratedColumns(null)).toEqual({});
   });
});
