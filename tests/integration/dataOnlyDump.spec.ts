/**
 * A dump with only the rows goes in tables that already have their foreign keys: the referenced rows must come first,
 * and what no order can solve is told in the dump.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createClient, getEngine } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-data-only-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} dump with only the rows`, () => {
      let place: Place;
      const file = path.join(dir, `${engine.name}.sql`);
      const q = (name: string) => place.client.dialect.quoteIdentifier(name);
      const ref = (table: string) => ['sqlite', 'firebird'].includes(engine.name) ? q(table) : `${q(place.schema)}.${q(table)}`;
      const raw = (sql: string) => place.client.raw(sql, { split: false });

      beforeAll(async () => {
         place = await openPlace(engine, `it_dataonly_${engine.name}`);
      });
      beforeEach(async () => await place.reset());
      afterAll(async () => await place?.close());

      const createTable = (name: string, parent?: string) => raw(`CREATE TABLE ${ref(name)} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('parent')} INTEGER${
         parent ? `, FOREIGN KEY (${q('parent')}) REFERENCES ${ref(parent)} (${q('id')})` : ''})`);
      const insert = (name: string, id: number, parent: number | null = null) => raw(`INSERT INTO ${ref(name)} (${q('id')}, ${q('parent')}) VALUES (${id}, ${parent})`);
      const count = async (name: string) => (await raw(`SELECT ${q('id')} FROM ${ref(name)}`)).rows.length;

      /** Text of the dump of the tables, in the order the window gives them */
      const dump = async (names: string[], includeStructure = false) => {
         const tables = names.map(table => ({ table, includeStructure, includeContent: true, includeDropStatement: includeStructure }));
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const exporter: any = await getEngine(engine.name).createExporter(place.client, tables, {
            schema: place.schema, tables, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes'
         } as never);
         const errors: string[] = [];
         exporter.on('error', (error: unknown) => errors.push(String(error)));
         await exporter.run().catch((): null => null);
         expect(errors).toEqual([]);
         return fs.readFileSync(file, 'utf8');
      };

      /** Errors of the import of the last dump in the same schema */
      const load = async () => {
         const client = createClient({ client: engine.name, params: { ...await place.client.getDbConfig(), schema: place.schema }, poolSize: 1 } as never);
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const importer: any = await getEngine(engine.name).createImporter(client as never, { uid: 'x', destination: 'file', schema: place.schema, type: engine.name, file } as never);
         const errors: string[] = [];
         importer.on('query-error', (error: Error) => errors.push(error.message));
         importer.on('error', (error: unknown) => errors.push(String(error)));
         await importer.run().catch((): null => null);
         await client.destroy();
         return errors;
      };

      it('goes back in tables whose alphabetical order is not the one of their foreign keys', async () => {
         await createTable('c_root');
         await createTable('b_middle', 'c_root');
         await createTable('a_leaf', 'b_middle');
         await insert('c_root', 1);
         await insert('b_middle', 2, 1);
         await insert('a_leaf', 3, 2);

         const text = await dump(['a_leaf', 'b_middle', 'c_root']);
         expect(text).not.toContain('refer to each other');
         for (const table of ['a_leaf', 'b_middle', 'c_root']) await raw(`DELETE FROM ${ref(table)}`);
         expect(await load()).toEqual([]);
         for (const table of ['a_leaf', 'b_middle', 'c_root']) expect(await count(table)).toBe(1);
      });

      it.runIf(engine.name === 'pg')('writes the partitions of a referenced table before the ones that refer to them', async () => {
         for (const [name, parent] of [['z_parent'], ['a_child', 'z_parent']]) {
            await raw(`CREATE TABLE ${ref(name)} (id INTEGER PRIMARY KEY, parent INTEGER${parent ? ` REFERENCES ${ref(parent)} (id)` : ''}) PARTITION BY RANGE (id)`);
            await raw(`CREATE TABLE ${ref(`${name}_1`)} PARTITION OF ${ref(name)} FOR VALUES FROM (0) TO (100)`);
         }
         await insert('z_parent', 1);
         await insert('a_child', 2, 1);

         expect(await dump(['a_child', 'a_child_1', 'z_parent', 'z_parent_1'])).not.toContain('refer to each other');
         for (const table of ['a_child', 'z_parent']) await raw(`DELETE FROM ${ref(table)}`);
         expect(await load()).toEqual([]);
         expect(await count('a_child')).toBe(1);
      });

      it.runIf(['pg', 'mssql', 'firebird'].includes(engine.name))('tells the foreign keys that no order satisfies', async () => {
         await createTable('a_first');
         await createTable('b_second', 'a_first');
         await createTable('c_self', 'c_self');
         await createTable('d_plain', 'a_first');
         await raw(`ALTER TABLE ${ref('a_first')} ADD CONSTRAINT ${q('loop_fk')} FOREIGN KEY (${q('parent')}) REFERENCES ${ref('b_second')} (${q('id')})`);
         const names = ['a_first', 'b_second', 'c_self', 'd_plain'];

         const told = (text: string) => text.split(/\r?\n/).filter(line => line.startsWith('--  ')).map(line => line.slice(2).trim()).sort();
         const text = await dump(names);
         expect(text).toContain('refer to each other');
         expect(told(text)).toEqual([expect.stringMatching(/^(a_first -> b_second|b_second -> a_first)$/), 'c_self -> c_self']);

         // With the structure they are created after the rows
         expect(await dump(names, true)).not.toContain('refer to each other');
      });
   });
}
