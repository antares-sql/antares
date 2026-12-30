/** Doubles written by a copy, and read by it and by the grids, keep every bit: some engines and drivers round the digits they read */
import customizations from 'common/customizations';
import { ConvertedColumn } from 'common/interfaces/conversion';
import { numberToPlainString } from 'common/libs/plainNumber';
import { literalsOf } from 'common/libs/sqlLiterals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fileValueSql } from '../../src/main/libs/dataImport/fileImport';
import { formatValue, rowConditions } from '../../src/main/libs/db/core/formatValue';
import { QueryDialect } from '../../src/main/libs/db/core/QueryDialect';
import { loadScriptEngine } from '../../src/main/libs/db/EngineRegistry';
import { createClient, getEngine } from '../helpers/loadedEngines';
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
   while (list.length < 1000) list.push((random() + random() / 2 ** 31) * 10 ** (list.length % 3 ? Math.floor(random() * (list.length % 5 ? 40 : 580)) - (list.length % 5 ? 20 : 290) : 0));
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

      // The dump gives them back too
      const file = path.join(os.tmpdir(), `antares-it-doubles-${name}-${process.pid}.sql`);
      const errors: string[] = [];
      try {
         const tables = [{ table: 'doubles', includeStructure: true, includeContent: true, includeDropStatement: true }];
         const exporter = await getEngine(name).createExporter(client as never, tables as never, {
            schema, tables, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'rows'
         });
         exporter.on('error', (error: unknown) => errors.push(String(error)));
         await exporter.run();
         const target = createClient({ client: name, params: { ...await client.getDbConfig(), schema }, poolSize: 1 } as never);
         const importer = await getEngine(name).createImporter(target as never, { uid: 'x', destination: 'file', schema, type: name, file } as never);
         for (const event of ['query-error', 'error']) importer.on(event, (error: unknown) => errors.push(String(error)));
         await importer.run();
      }
      finally {
         fs.rmSync(file, { force: true });
      }
      expect(errors).toEqual([]);
      check((await client.raw(query, { split: false })).rows);
   });

   it('are found again by their value', async () => {
      const { client, schema } = place;
      const table = { schema, table: 'doubles' };
      const id = (text: string) => client.dialect.quoteIdentifier(text);
      const missing: number[] = [];
      const { rows } = await client.raw(`SELECT ${id('id')}, ${id('d')} FROM ${name === 'firebird' ? '' : `${id(schema)}.`}${id('doubles')}`, { split: false });
      for (const row of rows.slice(0, 200)) {
         const { rows: [found] } = await client.select('COUNT(*) AS n').schema(schema).from('doubles').where(rowConditions(client.dialect, table, row)).run();
         if (Number(Object.values(found)[0]) !== 1) missing.push(row.d);
      }
      expect(missing).toEqual([]);
   });

   // The files and the grid write them without exponent
   it.each([
      ['typed in a cell', (dialect, text) => formatValue(dialect, TYPES[name], text, { readFile: null }).sql],
      ['imported from a file', (dialect, text) => fileValueSql(dialect, TYPES[name], text)],
      ['copied as SQL', (_, text) => literalsOf(name).ofColumn(Number(text), { type: TYPES[name] })]
   ] as [string, (dialect: QueryDialect, text: string) => string][])('are the same when %s', async (_, write) => {
      const { client, schema } = place;
      const { dialect } = client;
      const id = (text: string) => dialect.quoteIdentifier(text);
      const ref = `${name === 'firebird' ? '' : `${id(schema)}.`}${id('typed')}`;
      await client.raw(`DROP TABLE ${ref}`, { split: false }).catch((): null => null);
      await client.raw(`CREATE TABLE ${ref} (${id('id')} INT NOT NULL PRIMARY KEY, ${id('d')} ${TYPES[name]})`, { split: false });

      const texts = values.flatMap(value => [String(value), numberToPlainString(value)]);
      const refused: string[] = [];
      for (let from = 0; from < texts.length; from += 100) {
         // One INSERT for many rows: the numbers of a column can get a common type, with no room for all their digits
         const rows = texts.slice(from, from + 100).map((text, i) => `(${from + i}, ${write(dialect, text)})`);
         const insert = (some: string[]) => `INSERT INTO ${ref} (${id('id')}, ${id('d')}) VALUES ${some.join(', ')}`;
         for (const statement of dialect.multiRowInsert ? [insert(rows)] : dialect.statementBlocks(rows.map(row => insert([row]))))
            await client.raw(statement, { split: false }).catch((err: Error) => refused.push(`${statement.slice(0, 200)}: ${err.message}`));
      }
      const { rows } = await client.raw(`SELECT ${id('id')}, ${id('d')} FROM ${ref}`, { split: false });
      const wrong = rows.filter(({ id, d }: { id: number; d: unknown }) => Number(d) !== values[Math.floor(id / 2)]).map(({ id, d }: { id: number; d: unknown }) => `${texts[id].slice(0, 40)} -> ${d}`);
      expect({ rows: rows.length, wrongs: wrong.length, wrong: wrong.slice(0, 10), refused: refused.slice(0, 3) }).toEqual({ rows: texts.length, wrongs: 0, wrong: [], refused: [] });
   });

   // No exponent in the whole INSERT: as decimals of one type, SQL Server and DuckDB have no place for all the digits
   it.each([
      ['typed in a cell', (dialect, text) => formatValue(dialect, TYPES[name], text, { readFile: null }).sql],
      ['imported from a file', (dialect, text) => fileValueSql(dialect, TYPES[name], text)],
      ['copied as SQL', (_, text) => literalsOf(name).ofColumn(Number(text), { type: TYPES[name] })]
   ] as [string, (dialect: QueryDialect, text: string) => string][])('large and small ones are the same in one INSERT when %s', async (_, write) => {
      const { client, schema } = place;
      const { dialect } = client;
      const id = (text: string) => dialect.quoteIdentifier(text);
      const ref = `${name === 'firebird' ? '' : `${id(schema)}.`}${id('mixed')}`;
      await client.raw(`DROP TABLE ${ref}`, { split: false }).catch((): null => null);
      await client.raw(`CREATE TABLE ${ref} (${id('id')} INT NOT NULL PRIMARY KEY, ${id('d')} ${TYPES[name]})`, { split: false });

      const texts = ['100000000000000000000', '0.000001234567890123456', '-0.1234567890123456', '5', '1234567.890123456'];
      const rows = texts.map((text, i) => `(${i}, ${write(dialect, text)})`);
      const insert = (some: string[]) => `INSERT INTO ${ref} (${id('id')}, ${id('d')}) VALUES ${some.join(', ')}`;
      for (const statement of dialect.multiRowInsert ? [insert(rows)] : dialect.statementBlocks(rows.map(row => insert([row]))))
         await client.raw(statement, { split: false });
      const { rows: read } = await client.raw(`SELECT ${id('d')} FROM ${ref} ORDER BY ${id('id')}`, { split: false });
      expect(read.map(({ d }: { d: unknown }) => Number(d))).toEqual(texts.map(Number));
   });

   it.runIf(name === 'pg')('keep the short form of the reals', async () => {
      const { rows } = await place.client.raw('SELECT 0.1::real AS a, 16777216::real AS b, ARRAY[0.1, 3.3]::real[] AS c, \'NaN\'::real AS d, 1.17549435e-38::real AS e', { split: false });
      expect(rows).toEqual([{ a: 0.1, b: 16777216, c: [0.1, 3.3], d: 'NaN', e: expect.any(Number) }]);
      expect(Math.fround(rows[0].e)).toBe(Math.fround(1.17549435e-38));
   });
});
