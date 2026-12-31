/** Keys and indexes of the columns of a result: all of them, and the strongest one as its key, whatever their names */
import { TableField } from 'common/interfaces/antares';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_result_keys';
const CHILD = 'it_result_keys_child';

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} keys of the columns of a result`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = (name = TABLE) => engine.name === 'firebird' ? q(name) : `${q(schema)}.${q(name)}`;
      const drop = async () => {
         for (const name of [CHILD, TABLE]) await client.raw(`DROP TABLE ${table(name)}`).catch((): null => null);
      };
      const fieldsOf = async (query: string): Promise<TableField[]> => (await client.raw(query, { nest: true, details: true, schema })).fields;

      beforeAll(async () => {
         client = await engine.connect();
         await drop();
         await client.raw(`CREATE TABLE ${table()} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('code')} INTEGER NOT NULL, ${q('kind')} INTEGER, ${q('note')} INTEGER)`);
         // SQLite wants the schema before the name of the index, not of the table
         const isSqlite = engine.name === 'sqlite';
         const index = (name: string, column: string, unique = '', second = '') =>
            client.raw(`CREATE ${unique} INDEX ${isSqlite ? `${q(schema)}.` : ''}${q(name)} ON ${isSqlite ? q(TABLE) : table()} (${q(column)}${second ? `, ${q(second)}` : ''})`);
         // The weaker index is the first both by name and, created last, in the list of SQLite
         await index('it_z_code', 'code', 'UNIQUE');
         await index('it_a_code', 'code');
         await index('it_a_id', 'id');
         await index('it_a_kind', 'kind');
         await index('it_b_pair', 'kind', '', 'note');
         const parent = isSqlite ? q(TABLE) : table();
         await client.raw(`CREATE TABLE ${table(CHILD)} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('parent_id')} INTEGER, CONSTRAINT ${q('it_fk_parent')} FOREIGN KEY (${q('parent_id')}) REFERENCES ${parent} (${q('id')}))`);
      });

      afterAll(async () => {
         if (!client) return;
         await drop();
         await client.destroy();
      });

      it('is the strongest one', async () => {
         const fields = await fieldsOf(`SELECT ${q('id')}, ${q('code')}, ${q('kind')} FROM ${table()}`);
         expect(fields.map(field => [field.name, field.key || null])).toEqual([['id', 'pri'], ['code', 'uni'], ['kind', 'mul']]);
      });

      it('come with all the indexes', async () => {
         const fields = await fieldsOf(`SELECT * FROM ${table()}`);
         const names = fields.map(field => field.indexes.filter(index => index.type !== 'PRIMARY').map(index => index.name).sort());
         expect(names).toEqual([['it_a_id'], ['it_a_code', 'it_z_code'], ['it_a_kind', 'it_b_pair'], ['it_b_pair']]);
         expect(fields.map(field => field.indexes.some(index => index.type === 'PRIMARY'))).toEqual([true, false, false, false]);
         expect(fields[3].indexes[0]).toEqual({ name: 'it_b_pair', type: 'INDEX', fields: ['kind', 'note'] });
         expect(fields.every(field => !field.foreigns.length)).toBe(true);
      });

      it('come with the foreign keys', async () => {
         const [id, parent] = await fieldsOf(`SELECT * FROM ${table(CHILD)}`);
         expect(id.foreigns).toEqual([]);
         expect(parent.foreigns).toMatchObject([{ refTable: TABLE, refField: 'id' }]);
         expect(parent.indexes.filter(index => index.type !== 'INDEX')).toEqual([]);
      });

      it('are those of the column of the table, not of its name in the result', async () => {
         const [note, id] = await fieldsOf(`SELECT ${q('note')} AS ${q('id')}, ${q('id')} AS ${q('note')} FROM ${table()}`);
         expect(note.key || null).not.toBe('pri');
         expect(note.indexes.map(index => index.name)).toEqual(['it_b_pair']);
         expect(id.key).toBe('pri');
      });

      // DuckDB doesn't tell where the columns of a join come from
      it.skipIf(engine.name === 'duckdb')('are not those of a column with the same name in another table', async () => {
         const [parent, child] = await fieldsOf(`SELECT p.${q('id')}, c.${q('id')} FROM ${table()} p JOIN ${table(CHILD)} c ON c.${q('parent_id')} = p.${q('id')}`);
         const named = (field: TableField) => field.indexes.some(index => index.name === 'it_a_id');
         expect([named(parent), named(child)]).toEqual([true, false]);
      });
   });
}
