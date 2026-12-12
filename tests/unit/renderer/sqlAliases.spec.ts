import { describe, expect, it } from 'vitest';

import { resolveTableAlias } from '@/libs/editor/sql/aliases';

/** The cursor is where `|` is */
const resolve = (sql: string, alias: string) => {
   const pos = sql.indexOf('|');
   return resolveTableAlias(sql.replace('|', ''), pos, alias);
};

describe('resolveTableAlias', () => {
   it('finds the table of an alias after FROM, with or without AS', () => {
      expect(resolve('SELECT f.| FROM film f', 'f')).toEqual({ table: 'film' });
      expect(resolve('SELECT f.| FROM film AS f', 'f')).toEqual({ table: 'film' });
      expect(resolve('SELECT f.| FROM film as f WHERE f.film_id = 1', 'f')).toEqual({ table: 'film' });
   });

   it('finds aliases of joined tables and of comma lists', () => {
      const join = 'SELECT a.|, f.title FROM film f\nLEFT JOIN film_actor fa ON fa.film_id = f.film_id\nINNER JOIN actor a USING (actor_id)';
      expect(resolve(join, 'a')).toEqual({ table: 'actor' });
      expect(resolve(join, 'fa')).toEqual({ table: 'film_actor' });
      expect(resolve('SELECT c.| FROM city c, country co WHERE c.country_id = co.country_id', 'co')).toEqual({ table: 'country' });
   });

   it('finds aliases in UPDATE and DELETE statements', () => {
      expect(resolve('UPDATE film f SET f.| = 1', 'f')).toEqual({ table: 'film' });
      expect(resolve('DELETE f FROM film f WHERE f.|', 'f')).toEqual({ table: 'film' });
   });

   it('keeps the schema of a qualified table and drops quotes', () => {
      expect(resolve('SELECT f.| FROM pagila.film f', 'f')).toEqual({ schema: 'pagila', table: 'film' });
      expect(resolve('SELECT f.| FROM "pagila"."film" "f"', 'f')).toEqual({ schema: 'pagila', table: 'film' });
      expect(resolve('SELECT f.| FROM `film` AS `f`', 'f')).toEqual({ table: 'film' });
      expect(resolve('SELECT f.| FROM [dbo].[film] f', 'f')).toEqual({ schema: 'dbo', table: 'film' });
   });

   it('matches the alias whatever its case', () => {
      expect(resolve('SELECT F.| FROM film f', 'F')).toEqual({ table: 'film' });
   });

   it('does not take keywords for aliases', () => {
      expect(resolve('SELECT where.| FROM film WHERE film_id = 1', 'where')).toBeNull();
      expect(resolve('SELECT left.| FROM film LEFT JOIN actor ON true', 'left')).toBeNull();
   });

   it('looks only in the statement around the cursor', () => {
      const sql = 'SELECT * FROM actor f;\nSELECT f.| FROM film f;\nSELECT * FROM city f';
      expect(resolve(sql, 'f')).toEqual({ table: 'film' });
      expect(resolve('SELECT * FROM film f;\nSELECT f.|', 'f')).toBeNull();
   });

   it('returns null for unknown aliases and plain table names', () => {
      expect(resolve('SELECT x.| FROM film f', 'x')).toBeNull();
      expect(resolve('SELECT film.| FROM film', 'film')).toBeNull();
   });
});
