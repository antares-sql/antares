import { parseIndexParts, parseTableDefinition } from 'src/main/libs/db/engines/sqlite/SQLiteParsers';
import { describe, expect, it } from 'vitest';

describe('parseTableDefinition', () => {
   it('finds what the pragmas don\'t tell: collations, checks and when a foreign key is checked', () => {
      const sql = `CREATE TABLE t ( -- a comment, with a comma (
         "a, b" TEXT COLLATE NOCASE DEFAULT 'CHECK (x)' CONSTRAINT "the check" CHECK (length("a, b") > 0),
         [c] INT CHECK (c IN (1, 2)) REFERENCES p (id) DEFERRABLE INITIALLY DEFERRED,
         d INT REFERENCES q,
         e TEXT COLLATE "RTRIM",
         CONSTRAINT both CHECK (c > d), FOREIGN KEY (d) REFERENCES r (id) ON DELETE CASCADE NOT DEFERRABLE
      ) STRICT`;
      expect(parseTableDefinition(sql)).toEqual({
         collations: { 'a, b': 'NOCASE', e: 'RTRIM' },
         checks: [{ name: 'the check', clause: 'length("a, b") > 0' }, { name: '', clause: 'c IN (1, 2)' }, { name: 'both', clause: 'c > d' }],
         deferrals: ['DEFERRABLE INITIALLY DEFERRED', '', 'NOT DEFERRABLE']
      });
   });

   it('answers nothing for a definition it doesn\'t have', () => {
      expect(parseTableDefinition(null)).toEqual({ collations: {}, checks: [], deferrals: [] });
   });
});

describe('parseIndexParts', () => {
   it('splits columns and expressions, without their order', () => {
      expect(parseIndexParts('CREATE INDEX "i (x" ON "t (y" ("a, b" DESC, lower(c || \',\') COLLATE NOCASE ASC, d + 1) WHERE a > 0')).toEqual(['"a, b"', 'lower(c || \',\')', 'd + 1']);
   });
});
