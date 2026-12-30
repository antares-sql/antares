/** Doubles written by a copy, and read by it and by the grids, keep every bit: some engines and drivers round the digits they read */
import customizations from 'common/customizations';
import { ConvertedColumn } from 'common/interfaces/conversion';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadScriptEngine } from '../../src/main/libs/db/EngineRegistry';
import { EngineName, getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';
import { readRows } from './helpers/readRows';

const TYPES: Record<EngineName, string> = {
   mysql: 'DOUBLE', maria: 'DOUBLE', pg: 'DOUBLE PRECISION', sqlite: 'REAL', firebird: 'DOUBLE PRECISION', mssql: 'FLOAT', duckdb: 'DOUBLE'
};

/** Always the same, from all the exponents: a generator with a seed */
const values = (() => {
   let seed = 1;
   const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
   const list = [0, 0.1, -81551.54, 1.7976931348623157e308, 2.3e-308, 0.23970861584022018];
   while (list.length < 1000) list.push((random() + random() / 2 ** 31) * 10 ** (list.length % 3 ? Math.floor(random() * 40) - 20 : 0));
   return list;
})();

describe.each(getTestEngines())('doubles of $name', testEngine => {
   const name = testEngine.name as EngineName;
   let place: Place;

   beforeAll(async () => {
      place = await openPlace(testEngine, `it_doubles_${name}`);
      await place.reset();
   });
   afterAll(async () => {
      await place?.reset();
      await place?.close();
   });

   it('are the ones given to the writer', async () => {
      const { client, schema } = place;
      const { dialect } = client;
      const writer = (await loadScriptEngine(name)).createSchemaWriter({
         client: name, dialect, schema, rules: customizations[name].conversion, tables: []
      });
      const write = writer.valueWriter({ name: 'd', kind: 'float', sourceKind: 'float', type: TYPES[name] } as ConvertedColumn);
      const id = (text: string) => dialect.quoteIdentifier(text);
      const ref = `${name === 'firebird' ? '' : `${id(schema)}.`}${id('doubles')}`;
      await client.raw(`CREATE TABLE ${ref} (${id('id')} INT NOT NULL PRIMARY KEY, ${id('d')} ${TYPES[name]})`, { split: false });

      const rows = values.map((value, i) => `(${i}, ${write(String(value))})`);
      const insert = (some: string[]) => `INSERT INTO ${ref} (${id('id')}, ${id('d')}) VALUES ${some.join(', ')}`;
      const statements = dialect.multiRowInsert
         ? Array.from({ length: 10 }, (_, i) => insert(rows.slice(i * 100, i * 100 + 100)))
         : dialect.statementBlocks(rows.map(row => insert([row])));
      for (const statement of statements) await client.raw(statement, { split: false });

      const check = (read: Record<string, unknown>[]) => {
         const wrong = read.filter(({ id, d }) => Number(d) !== values[Number(id)]).map(({ id, d }) => `${values[Number(id)]} -> ${d}`);
         expect({ rows: read.length, wrong }).toEqual({ rows: 1000, wrong: [] });
      };
      check((await readRows(place, 'doubles')).rows);

      // Table tabs, query tabs (twice: the drivers can cache how a result is read) and files with the rows
      const query = `SELECT ${id('id')}, ${id('d')} FROM ${ref}`;
      check((await client.raw(query, { split: false })).rows);
      for (let i = 0; i < 2; i++) {
         const { rows } = await client.raw(query, { split: false, nest: true, details: true, maxRows: 1000 });
         check(rows.map((row: Record<string, unknown>) => ({ id: Object.values(row)[0], d: Object.values(row)[1] })));
      }
      const streamed: Record<string, unknown>[] = [];
      for await (const { rows } of client.streamRows({ query }))
         streamed.push(...rows.map((row: unknown[]) => ({ id: row[0], d: row[1] })));
      check(streamed);
   });

   it.runIf(name === 'pg')('keep the short form of the reals', async () => {
      const { rows } = await place.client.raw('SELECT 0.1::real AS a, 16777216::real AS b, ARRAY[0.1, 3.3]::real[] AS c, \'NaN\'::real AS d, 1.17549435e-38::real AS e', { split: false });
      expect(rows).toEqual([{ a: 0.1, b: 16777216, c: [0.1, 3.3], d: 'NaN', e: expect.any(Number) }]);
      expect(Math.fround(rows[0].e)).toBe(Math.fround(1.17549435e-38));
   });
});
