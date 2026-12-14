import { describe, expect, it } from 'vitest';

import { completionScope } from '@/libs/editor/sql/clause';

describe('completionScope', () => {
   it('offers tables, views and functions after the keywords that name a table, without columns', () => {
      const tables = { entities: ['table', 'view', 'materializedView', 'function'], columns: false };
      expect(completionScope('SELECT * FROM ')).toEqual(tables);
      expect(completionScope('SELECT * FROM film f\nLEFT JOIN ')).toEqual(tables);
      expect(completionScope('SELECT * FROM city c, ')).toEqual(tables);
      expect(completionScope('update ')).toEqual(tables);
      expect(completionScope('INSERT INTO ')).toEqual(tables);
      expect(completionScope('DROP TABLE ')).toEqual(tables);
      expect(completionScope('TRUNCATE ')).toEqual(tables);
   });

   it('offers only the elements named by their keyword', () => {
      expect(completionScope('DROP TRIGGER ')).toEqual({ entities: ['trigger'], columns: false });
      expect(completionScope('ALTER EVENT ')).toEqual({ entities: ['scheduler'], columns: false });
      expect(completionScope('CALL ')).toEqual({ entities: ['routine'], columns: false });
      expect(completionScope('EXEC ')).toEqual({ entities: ['routine'], columns: false });
      expect(completionScope('EXECUTE PROCEDURE ')).toEqual({ entities: ['routine'], columns: false });
      expect(completionScope('DROP FUNCTION ')).toEqual({ entities: ['function'], columns: false });
   });

   it('offers columns and everything but triggers, events and procedures in expressions', () => {
      const expression = { entities: ['table', 'view', 'materializedView', 'function'], columns: true };
      expect(completionScope('SELECT ')).toEqual(expression);
      expect(completionScope('SELECT * FROM film WHERE ')).toEqual(expression);
      expect(completionScope('SELECT * FROM film f JOIN actor a ON ')).toEqual(expression);
      expect(completionScope('UPDATE film SET ')).toEqual(expression);
   });

   it('follows the innermost clause, also inside subqueries', () => {
      expect(completionScope('SELECT * FROM film WHERE film_id IN (SELECT film_id FROM ').columns).toBe(false);
      expect(completionScope('SELECT * FROM (SELECT ').columns).toBe(true);
      expect(completionScope('SELECT * FROM (SELECT film_id FROM film) f JOIN ').columns).toBe(false);
      expect(completionScope('INSERT INTO film (title, ').columns).toBe(true); // the column list of the table
   });

   it('looks only at the current statement, and ignores strings', () => {
      expect(completionScope('SELECT * FROM film;\nSELECT ').columns).toBe(true);
      expect(completionScope('SELECT * FROM film WHERE title = \'from \' AND ').columns).toBe(true);
   });

   it('offers everything when no clause is known', () => {
      expect(completionScope('')).toEqual({ entities: 'all', columns: true });
      expect(completionScope('BEGIN;\n')).toEqual({ entities: 'all', columns: true });
   });
});
