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

describe('resolveTableAlias with subqueries and CTEs', () => {
   it('gives the columns of the select list of a subquery', () => {
      expect(resolve('SELECT s.| FROM (SELECT film_id, title AS name, count(*) total, f.rating FROM film f) s', 's'))
         .toEqual({ columns: ['film_id', 'name', 'total', 'rating'], expand: [] });
   });

   it('skips expressions without a name and DISTINCT', () => {
      expect(resolve('SELECT s.| FROM (SELECT DISTINCT a + b, title FROM film) AS s', 's'))
         .toEqual({ columns: ['title'], expand: [] });
   });

   it('expands * and table.* into the tables of the subquery', () => {
      expect(resolve('SELECT s.| FROM (SELECT * FROM film f) AS s', 's')).toEqual({ columns: [], expand: [{ table: 'film' }] });
      expect(resolve('SELECT s.| FROM (SELECT f.*, a.first_name FROM film f JOIN actor a ON true) s', 's'))
         .toEqual({ columns: ['first_name'], expand: [{ table: 'film' }] });
   });

   it('expands * into a nested subquery', () => {
      expect(resolve('SELECT s.| FROM (SELECT * FROM (SELECT title FROM film) i) s', 's'))
         .toEqual({ columns: [], expand: [{ columns: ['title'], expand: [] }] });
   });

   it('gives the columns of a CTE, by its name or by an alias', () => {
      const sql = 'WITH recent AS (SELECT film_id, title FROM film)\nSELECT |, r.title FROM recent r';
      const recent = { columns: ['film_id', 'title'], expand: [] as unknown[] };
      expect(resolve(sql.replace('|', 'r.|'), 'r')).toEqual(recent);
      expect(resolve(sql.replace('|', 'recent.|'), 'recent')).toEqual(recent);
   });

   it('reads RECURSIVE, column lists and more CTEs in a row', () => {
      const sql = 'WITH RECURSIVE a(x, y) AS (SELECT 1, 2), b AS (SELECT title FROM film) SELECT |, b.title FROM a, b';
      expect(resolve(sql, 'a')).toEqual({ columns: ['x', 'y'], expand: [] });
      expect(resolve(sql, 'b')).toEqual({ columns: ['title'], expand: [] });
   });

   it('lets a CTE hide a table with the same name', () => {
      expect(resolve('WITH film AS (SELECT 1 AS one) SELECT f.| FROM film f', 'f')).toEqual({ columns: ['one'], expand: [] });
   });
});
