/**
 * Editing and deleting result rows through the real IPC handlers, with rows that went to the renderer
 * and came back like the UI sends them (JSON-cloned by unproxify).
 */
import { LONG_TEXT, STRUCTURED_TEXT } from 'common/fieldTypes';
import { TableField, TableForeign } from 'common/interfaces/antares';
import { binaryValue } from 'common/libs/binaryValue';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { buildInsertRow, initialStates } from '../../src/renderer/libs/insertRows';
import { fakeIpc } from '../helpers/fakeIpc';
import { EngineName, getTestEngines } from './helpers/engines';

const TABLE = 'it_row_edits';

/** Binary key column per engine */
const binaryKey: Record<EngineName, string> = {
   mysql: 'BINARY(16)',
   maria: 'BINARY(16)',
   pg: 'BYTEA',
   sqlite: 'BLOB',
   firebird: 'CHAR(16) CHARACTER SET OCTETS',
   mssql: 'BINARY(16)',
   duckdb: 'BLOB'
};

/** Columns with a syntax of their own (name → type) per engine */
const structuredColumns: Record<EngineName, Record<string, string>> = {
   mysql: { j: 'JSON' },
   maria: { j: 'JSON' },
   pg: { j: 'JSON', jb: 'JSONB', x: 'XML' },
   sqlite: { j: 'JSON' },
   firebird: { j: 'BLOB SUB_TYPE TEXT' },
   mssql: { j: 'NVARCHAR(MAX)', x: 'XML' },
   duckdb: { j: 'JSON' }
};

const asRendererSendsIt = <T>(value: T): T => JSON.parse(JSON.stringify(value));

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} row edits`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const ids = [Buffer.from('00112233445566778899aabbccddeeff', 'hex'), Buffer.from('ffeeddccbbaa99887766554433221100', 'hex')];

      /** Rows as the query tab receives them */
      const readRows = async () => {
         const { rows } = await client.raw(`SELECT ${q('id')}, ${q('label')} FROM ${table()} ORDER BY ${q('label')}`, { nest: true, details: true, schema, autocommit: true });
         return rows as Record<string, unknown>[];
      };
      const labels = async () => (await readRows()).map(row => Object.entries(row).find(([key]) => key.endsWith('label'))[1]);
      /** A row as the renderer sends it, named as the columns of the table */
      const byColumn = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(asRendererSendsIt(row)).map(([key, value]) => [key.split('.').pop(), value]));

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc);
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${table()} (${q('id')} ${binaryKey[engine.name]} NOT NULL PRIMARY KEY, ${q('label')} VARCHAR(20))`);
         for (const [i, id] of ids.entries())
            await client.raw(`INSERT INTO ${table()} (${q('id')}, ${q('label')}) VALUES (${client.dialect.literals.blob(id)}, 'row${i}')`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      // #1017: binary keys came back as { "0": 0, "1": 17, ... } and ended up in the SQL as [object Object]
      it('updates a cell of a row with a binary primary key', async () => {
         const orgRow = byColumn((await readRows())[1]);
         const result = await ipc.invoke('update-table-rows', {
            uid, schema, table: TABLE, primary: 'id', rows: [{ orgRow, cells: [{ field: 'label', type: 'VARCHAR', content: 'edited' }] }]
         });

         expect(result).toMatchObject({ status: 'success' });
         expect(await labels()).toEqual(['edited', 'row0']);
      });

      it('updates a row found by all its values, some binary', async () => {
         const orgRow = byColumn((await readRows())[0]);
         const result = await ipc.invoke('update-table-rows', {
            uid, schema, table: TABLE, rows: [{ orgRow, cells: [{ field: 'label', type: 'VARCHAR', content: 'edited too' }] }]
         });

         expect(result).toMatchObject({ status: 'success' });
         expect(await labels()).toEqual(['edited too', 'row0']);
      });

      it('deletes a row with a binary primary key', async () => {
         const row = byColumn((await readRows())[0]);
         const result = await ipc.invoke('delete-table-rows', { uid, schema, table: TABLE, primary: 'id', rows: [row] });

         expect(result).toMatchObject({ status: 'success' });
         expect(await labels()).toEqual(['row0']);
      });

      it('inserts typed, generated and referenced binary keys', async () => {
         const child = 'it_row_edits_child';
         const childTable = table().replace(TABLE, child);
         const uuid = '10112233-4455-6677-8899-aabbccddeeff';
         const isShort = binaryKey[engine.name].includes('16');
         await client.raw(`DROP TABLE ${childTable}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${childTable} (${q('id')} ${binaryKey[engine.name]} NOT NULL PRIMARY KEY, ${q('ref')} ${binaryKey[engine.name]} REFERENCES ${engine.name === 'sqlite' ? q(TABLE) : table()}(${q('id')}))`);
         try {
            // The columns as the window has them
            const { fields: columns } = (await ipc.invoke('get-table-data', { uid, schema, table: child, limit: 10, page: 1 }) as { response: { fields: TableField[] } }).response;
            const keyUsage = [{ field: 'ref', refSchema: schema, refTable: TABLE, refField: 'id' }] as TableForeign[];
            const insert = async (id: object, ref: object) => {
               const states = initialStates(columns);
               Object.assign(states.id, id);
               Object.assign(states.ref, ref);
               expect(await ipc.invoke('insert-table-fake-rows', asRendererSendsIt({
                  uid, schema, table: child, repeat: 1, locale: 'en', fields: Object.fromEntries(columns.map(({ name, type }) => [name, type])), row: buildInsertRow(columns, states, () => null, keyUsage)
               }))).toEqual({ status: 'success' });
               const { rows } = await client.raw(`SELECT ${q('id')}, ${q('ref')} FROM ${childTable}`);
               await client.raw(`DELETE FROM ${childTable}`);
               return Object.values(rows[0]).map(value => value && binaryValue(value).toString('hex'));
            };
            const [first] = ids.map(id => id.toString('hex'));
            const hexUuid = uuid.replaceAll('-', '');

            expect(await insert({ origin: 'value', value: `0x${hexUuid}` }, { origin: 'value', value: `0x${first}` })).toEqual([hexUuid, first]);
            expect(await insert({ origin: 'value', value: uuid }, { origin: 'null' })).toEqual([isShort ? hexUuid : Buffer.from(uuid).toString('hex'), null]);
            expect(await insert({ origin: 'value', value: 'sixteen letters!' }, { origin: 'null' })).toEqual([Buffer.from('sixteen letters!').toString('hex'), null]);
            const [generated, existing] = await insert(
               { origin: 'generate', group: 'random', method: 'uuid' },
               { origin: 'generate', group: 'foreign', method: 'existing', params: { refSchema: schema, refTable: TABLE, refField: 'id' } }
            );
            expect(generated).toHaveLength(isShort ? 32 : 72);
            expect(existing).toBe(first);
         }
         finally {
            await client.raw(`DROP TABLE ${childTable}`);
         }
      });
   });
}

// #892: SQLite left column names unquoted in INSERT/UPDATE/WHERE/ORDER BY (near "-": syntax error)
for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} row edits on names with hyphens`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const TABLE = 'it-row-edits-hyphen';
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;

      const labels = async () => {
         const result = await ipc.invoke('get-table-data', { uid, schema, table: TABLE, limit: 100, page: 1, sortParams: { field: 'row-label', dir: 'desc' } }) as { response: { rows: Record<string, unknown>[] } };
         expect(result).toMatchObject({ status: 'success' });
         return result.response.rows.map((row: Record<string, unknown>) => row['row-label']);
      };

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc);
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${table()} (${q('row-id')} INTEGER NOT NULL PRIMARY KEY, ${q('row-label')} VARCHAR(20))`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('inserts rows', async () => {
         for (const [id, label] of [[1, 'a'], [2, 'b']]) {
            const result = await ipc.invoke('insert-table-fake-rows', {
               uid,
               schema,
               table: TABLE,
               repeat: 1,
               fields: { 'row-id': 'INTEGER', 'row-label': 'VARCHAR' },
               row: { 'row-id': { value: id }, 'row-label': { value: label } }
            });
            expect(result).toMatchObject({ status: 'success' });
         }

         expect(await labels()).toEqual(['b', 'a']);
      });

      it('updates a cell by primary key and by row values', async () => {
         const byKey = await ipc.invoke('update-table-rows', {
            uid, schema, table: TABLE, primary: 'row-id', rows: [{ orgRow: { 'row-id': 1 }, cells: [{ field: 'row-label', type: 'VARCHAR', content: 'c' }] }]
         });
         expect(byKey).toMatchObject({ status: 'success' });

         const byRow = await ipc.invoke('update-table-rows', {
            uid, schema, table: TABLE, rows: [{ orgRow: { 'row-id': 2, 'row-label': 'b' }, cells: [{ field: 'row-label', type: 'VARCHAR', content: 'd' }] }]
         });
         expect(byRow).toMatchObject({ status: 'success' });

         expect(await labels()).toEqual(['d', 'c']);
      });

      it('saves the changed cells of the grid together, or none of them', async () => {
         const cell = (content: unknown) => [{ field: 'row-label', type: 'VARCHAR', content }];
         const saved = await ipc.invoke('update-table-rows', {
            uid,
            schema,
            table: TABLE,
            primary: 'row-id',
            rows: [{ orgRow: { 'row-id': 1 }, cells: cell('it\'s') }, { orgRow: { 'row-id': 2 }, cells: cell('z') }]
         });
         expect(saved).toEqual({ status: 'success', response: { reload: false } });
         expect(await labels()).toEqual(['z', 'it\'s']);

         // The second row takes the key of the first one: refused, and the first change is undone
         const refused = await ipc.invoke('update-table-rows', {
            uid,
            schema,
            table: TABLE,
            primary: 'row-id',
            rows: [{ orgRow: { 'row-id': 1 }, cells: cell('lost') }, { orgRow: { 'row-id': 2 }, cells: [{ field: 'row-id', type: 'INTEGER', content: 1 }] }]
         });
         expect(refused).toMatchObject({ status: 'error' });
         expect(await labels()).toEqual(['z', 'it\'s']);

         await ipc.invoke('update-table-rows', {
            uid, schema, table: TABLE, primary: 'row-id', rows: [{ orgRow: { 'row-id': 1 }, cells: cell('c') }, { orgRow: { 'row-id': 2 }, cells: cell('d') }]
         });
         expect(await labels()).toEqual(['d', 'c']);
      });

      it('deletes rows by primary key and by row values', async () => {
         const byKey = await ipc.invoke('delete-table-rows', { uid, schema, table: TABLE, primary: 'row-id', rows: [{ 'row-id': 1 }] });
         expect(byKey).toMatchObject({ status: 'success' });

         const byRow = await ipc.invoke('delete-table-rows', { uid, schema, table: TABLE, rows: [{ 'row-id': 2, 'row-label': 'd' }] });
         expect(byRow).toMatchObject({ status: 'success' });

         expect(await labels()).toEqual([]);
      });

      it('deletes the rows with NULL in the unique key they are found by', async () => {
         const rows = [{ 'row-id': 3, 'row-label': null as string }, { 'row-id': 4, 'row-label': 'e' }];
         await client.raw(`INSERT INTO ${table()} (${q('row-id')}, ${q('row-label')}) VALUES (3, NULL)`);
         await client.raw(`INSERT INTO ${table()} (${q('row-id')}, ${q('row-label')}) VALUES (4, 'e')`);

         const result = await ipc.invoke('delete-table-rows', { uid, schema, table: TABLE, primary: 'row-label', rows });
         expect(result).toMatchObject({ status: 'success' });
         expect(await labels()).toEqual([]);
      });

      it('inserts rows generated by Faker in the chosen locale', async () => {
         const result = await ipc.invoke('insert-table-fake-rows', {
            uid,
            schema,
            table: TABLE,
            repeat: 1,
            locale: 'it',
            fields: { 'row-id': 'INTEGER', 'row-label': 'VARCHAR' },
            row: {
               'row-id': { group: 'random', method: 'number', params: { min: '10', max: '99' }, length: 0 },
               // Not applicable to the Italian locale: falls back to English
               'row-label': { group: 'name', method: 'suffix', params: {}, length: 20 }
            }
         });
         expect(result).toMatchObject({ status: 'success' });

         const rows = await labels();
         expect(rows).toHaveLength(1);
         expect(rows[0]).toMatch(/\S/);
         await client.raw(`DELETE FROM ${table()}`);
      });

      // By default MySQL changes it to the nearest one with a warning there, unless it is in the first row of the INSERT
      it.runIf(['mysql', 'maria'].includes(engine.name))('a generated number out of range is refused, not changed, in a table without transactions too', async () => {
         const target = `${q(schema)}.${q('it_strict_rows')}`;
         const insert = (repeat: number) => ipc.invoke('insert-table-fake-rows', {
            uid,
            schema,
            table: 'it_strict_rows',
            repeat,
            locale: 'en',
            fields: { n: 'TINYINT' },
            row: { n: { group: 'random', method: 'number', params: { min: '0', max: '200' }, length: 0 } }
         }) as Promise<{ status: string; response: string }>;
         try {
            for (const storage of ['MyISAM', 'InnoDB']) {
               await client.raw(`DROP TABLE IF EXISTS ${target}`);
               await client.raw(`CREATE TABLE ${target} (${q('n')} TINYINT NOT NULL) ENGINE=${storage}`);
               // About two in three have a first row that fits; 200 rows that all fit never happen
               for (let i = 0; i < 12; i++) {
                  const result = await insert(200);
                  expect(result.status, storage).toBe('error');
                  expect(result.response).toMatch(/Out of range value for column 'n'/);
                  expect(/no transactions/.test(result.response), storage).toBe(storage === 'MyISAM');
               }
               const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${target}`);
               if (storage === 'InnoDB') expect(Number(rows[0].n)).toBe(0);
               else expect(Number(rows[0].n)).toBeLessThan(12 * 200);
            }
         }
         finally {
            await client.raw(`DROP TABLE IF EXISTS ${target}`);
         }
      });

      // JSONB and XML were edited inline as plain strings instead of in the editor modal
      it('edits structured text columns in the editor modal', async () => {
         const docTable = engine.name === 'firebird' ? q(`${TABLE}_docs`) : `${q(schema)}.${q(`${TABLE}_docs`)}`;
         const columns = structuredColumns[engine.name];
         try {
            await client.raw(`DROP TABLE ${docTable}`).catch((): null => null);
            const defs = Object.entries(columns).map(([name, type]) => `${q(name)} ${type}`).join(', ');
            await client.raw(`CREATE TABLE ${docTable} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${defs})`);
            await client.raw(`INSERT INTO ${docTable} (${q('id')}) VALUES (1)`);

            const read = async () => {
               const result = await client.raw(`SELECT * FROM ${docTable}`, { nest: true, details: true, schema, autocommit: true });
               return result as { rows: Record<string, unknown>[]; fields: { name: string; type: string }[] };
            };

            const { fields } = await read();
            for (const name of Object.keys(columns)) {
               // The type the renderer receives must open the editor modal
               const { type } = fields.find(field => field.name === name);
               expect([...LONG_TEXT, ...STRUCTURED_TEXT], `${name}: ${type}`).toContain(type);

               const content = name === 'x' ? '<a>it\'s</a>' : '{"a": "it\'s", "b": [1, 2]}';
               const result = await ipc.invoke('update-table-rows', {
                  uid, schema, table: `${TABLE}_docs`, primary: 'id', rows: [{ orgRow: { id: 1 }, cells: [{ field: name, type, content }] }]
               });
               expect(result).toMatchObject({ status: 'success' });
            }

            const [row] = (await read()).rows;
            for (const name of Object.keys(columns)) {
               const value = Object.entries(row).find(([key]) => key.endsWith(name))[1];
               if (name === 'x') expect(value).toBe('<a>it\'s</a>');
               else expect(typeof value === 'string' ? JSON.parse(value) : value).toEqual({ a: 'it\'s', b: [1, 2] });
            }
         }
         finally {
            await client.raw(`DROP TABLE ${docTable}`).catch((): null => null);
         }
      });
   });
}
