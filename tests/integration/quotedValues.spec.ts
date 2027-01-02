/**
 * The texts that the app writes in its queries stay texts with any setting of the server: names and values come from
 * whoever can write them in the database, not from the user of the app
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_quoted_values';
const TAB = { autocommit: false, tabUid: 'quoted' };

for (const engine of getTestEngines().filter(({ name }) => ['mysql', 'maria'].includes(name))) {
   describe.sequential(`${engine.name} with NO_BACKSLASH_ESCAPES`, () => {
      let place: Place;
      let client: Place['client'];
      let single: Place['client'];
      let mode: string;

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
         mode = (await place.client.raw('SELECT @@GLOBAL.sql_mode AS mode')).rows[0].mode;
         await place.client.raw(`SET GLOBAL sql_mode = '${mode},NO_BACKSLASH_ESCAPES'`);
         client = await engine.connect();
         single = await engine.connect({ poolSize: 0 });
      });
      afterAll(async () => {
         if (mode !== undefined) await place.client.raw(`SET GLOBAL sql_mode = '${mode}'`);
         await client?.destroy();
         await single?.destroy();
         await place?.close();
      });

      it('every connection reads the texts of the app as they are written', async () => {
         const value = 'x\' OR 1=1 -- \\';
         const query = `SELECT ${client.dialect.quoteString(value)} AS value, @@SESSION.sql_mode AS mode`;
         const results = await Promise.all([...Array.from({ length: 10 }, () => client.raw(query)), client.raw(query, TAB), single.raw(query)]);
         for (const { rows: [row] } of results) {
            expect(row.value).toBe(value);
            // The rest of the mode is the one of the server, and of the driver
            expect(row.mode.replace('IGNORE_SPACE,', '')).toBe(mode);
         }
      });

      it('a value never changes the rows that are deleted', async () => {
         await client.raw(`CREATE TABLE ${SCHEMA}.messages (author VARCHAR(20), msg VARCHAR(60))`);
         const evil = { author: 'mallory', msg: 'x\' OR 1=1 -- ' };
         await client.raw(`INSERT INTO ${SCHEMA}.messages VALUES ('alice', 'hi'), ('bob', 'hello'), ('mallory', 'x'' OR 1=1 -- ')`);
         const where = Object.entries(evil).map(([name, value]) => `${name} = ${client.dialect.quoteString(value)}`).join(' AND ');
         await client.raw(`DELETE FROM ${SCHEMA}.messages WHERE ${where}`);
         expect((await client.raw(`SELECT author FROM ${SCHEMA}.messages ORDER BY author`)).rows).toEqual([{ author: 'alice' }, { author: 'bob' }]);
      });
   });
}

for (const engine of getTestEngines().filter(({ name }) => name === 'pg')) {
   describe.sequential('pg with standard_conforming_strings off', () => {
      let admin: Place['client'];
      let client: Place['client'];
      let single: Place['client'];

      beforeAll(async () => {
         admin = await engine.connect();
         await admin.raw(`DROP DATABASE IF EXISTS ${SCHEMA}`);
         await admin.raw(`CREATE DATABASE ${SCHEMA}`);
         await admin.raw(`ALTER DATABASE ${SCHEMA} SET standard_conforming_strings = off`);
         client = await engine.connect({ overrides: { database: SCHEMA } });
         single = await engine.connect({ overrides: { database: SCHEMA }, poolSize: 0 });
      });
      afterAll(async () => {
         await client?.destroy();
         await single?.destroy();
         await admin?.raw(`DROP DATABASE IF EXISTS ${SCHEMA} WITH (FORCE)`).catch((): null => null);
         await admin?.destroy();
      });

      it('every connection reads the texts of the app as they are written', async () => {
         const value = 'C:\\new\\\' \\';
         const query = `SELECT ${client.dialect.quoteString(value)} AS value`;
         const results = await Promise.all([...Array.from({ length: 10 }, () => client.raw(query)), client.raw(query, TAB), single.raw(query)]);
         for (const { rows } of results) expect(rows).toEqual([{ value }]);
      });

      it('the name of a table never runs as SQL', async () => {
         const table = 'o\\\';CREATE TABLE stolen();SELECT 1 ordinal_position--';
         await client.raw(`CREATE TABLE "${table}" (id INT)`, { split: false });
         const columns = await client.getTableColumns({ schema: 'public', table });
         expect((await client.raw('SELECT to_regclass(\'public.stolen\') IS NULL AS safe')).rows).toEqual([{ safe: true }]);
         expect(columns.map(({ name }: { name: string }) => name)).toEqual(['id']);
      });
   });
}
