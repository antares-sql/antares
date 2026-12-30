/**
 * The values of valueIntegrity.spec.ts through the ways that move a whole table: a dump imported again, a copy to another
 * schema and a migration script. The text the server gives of each one must stay the same. The values of a type are in one
 * column: the rows of an INSERT can get a common type.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createClient, getEngine } from '../helpers/loadedEngines';
import { copy } from './helpers/copy';
import { getTestEngines } from './helpers/engines';
import { migrate } from './helpers/migrate';
import { openPlace, Place } from './helpers/places';
import { valueCases, valueText } from './helpers/valueCases';

const TABLE = 'all_values';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (task: any) => new Promise<void>((resolve, reject) => {
   task.once('end', () => resolve());
   task.once('error', reject);
   Promise.resolve(task.run()).catch(reject);
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} values moved with their table`, () => {
      const { name } = engine;
      const types = [...new Set(valueCases[name].map(([type]) => type))];
      const valuesOf = (type: string) => valueCases[name].filter(([other]) => other === type).map(([, value]) => value);
      const rowCount = Math.max(...types.map(type => valuesOf(type).length));
      const file = path.join(os.tmpdir(), `antares-it-values-${name}-${process.pid}.sql`);
      let source: Place;
      let target: Place;
      let before: Record<string, unknown>;

      const q = (id: string) => source.client.dialect.quoteIdentifier(id);
      const tableOf = ({ schema }: Place) => name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const query = (place: Place, sql: string) => place.client.raw(sql, { schema: place.schema, split: false });
      /** Of a SQL_VARIANT the type of the value and its bytes */
      const textOf = (column: string, type: string) => type === 'SQL_VARIANT'
         ? `CONVERT(VARCHAR(128), SQL_VARIANT_PROPERTY(${column}, 'BaseType')) + ' ' + CONVERT(VARCHAR(200), CONVERT(VARBINARY(90), ${column}), 1)`
         : valueText[name](column, type);
      /** The text of each value, with its case to tell which one changed */
      const texts = async (place: Place) => {
         const { rows } = await query(place, `SELECT ${types.map((type, i) => `${textOf(q(`c${i}`), type)} AS ${q(`t${i}`)}`).join(', ')} FROM ${tableOf(place)} ORDER BY ${q('id')}`);
         expect(rows).toHaveLength(rowCount);
         return Object.fromEntries(rows.flatMap((row: Record<string, unknown>, n: number) => types.map((type, i) => [`${type} ${valuesOf(type)[n] ?? `NULL ${n}`}`, row[`t${i}`]])));
      };

      beforeAll(async () => {
         source = await openPlace(engine, 'it_values_src');
         target = await openPlace(engine, 'it_values_dst');
         await source.reset();
         await target.reset();
         await query(source, `CREATE TABLE ${tableOf(source)} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${types.map((type, i) => `${q(`c${i}`)} ${type}`).join(', ')}, ${q('label')} VARCHAR(10))`);
         for (let n = 0; n < rowCount; n++)
            await query(source, `INSERT INTO ${tableOf(source)} (${q('id')}, ${types.map((_, i) => q(`c${i}`)).join(', ')}) VALUES (${n + 1}, ${types.map(type => valuesOf(type)[n] ?? 'NULL').join(', ')})`);
         before = await texts(source);
      }, 120000);

      afterAll(async () => {
         fs.rmSync(file, { force: true });
         await source?.close();
         await target?.close();
      });

      it('in a dump', async () => {
         const tables = [{ table: TABLE, includeStructure: true, includeContent: true, includeDropStatement: true }];
         await run(getEngine(name).createExporter(source.client, tables, {
            schema: source.schema, tables, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'rows', targetSchema: target.schema
         } as never));

         const client = ['sqlite', 'firebird'].includes(name)
            ? target.client
            : createClient({ client: name, params: { ...await target.client.getDbConfig(), schema: target.schema }, poolSize: 1 } as never);
         const importer = await getEngine(name).createImporter(client, { uid: 'it', destination: 'file', schema: target.schema, type: name, file } as never);
         const errors: string[] = [];
         importer.on('query-error', (err: { message: string }) => errors.push(err.message));
         await run(importer);
         expect(errors).toEqual([]);
         expect(await texts(target)).toEqual(before);
      }, 120000);

      it('in a copy', async () => {
         await target.reset();
         expect(await copy(source, target)).toMatchObject({ type: 'end' });
         expect(await texts(target)).toEqual(before);
      }, 120000);

      it('in a table changed by a migration', async () => {
         const index = `${name === 'sqlite' ? `${q('main')}.` : ''}${q('ix_label')}`; // SQLite wants the schema there
         await query(source, `ALTER TABLE ${tableOf(source)} ADD ${q('added')} INTEGER`);
         // Smaller there: SQLite and DuckDB write the table again
         await query(source, `UPDATE ${tableOf(source)} SET ${q('label')} = 'x'`);
         await migrate(source, target);
         expect(await texts(target)).toEqual(before);
         await query(target, `ALTER TABLE ${tableOf(target)} ADD ${q('extra')} INTEGER ${name === 'duckdb' ? '' : 'DEFAULT 5'}`);
         await query(target, `CREATE INDEX ${index} ON ${name === 'sqlite' ? q(TABLE) : tableOf(target)} (${q('label')})`);
         await migrate(source, target);
         expect(await texts(target)).toEqual(before);
      }, 120000);
   });
}
