/** The key of a column in the fields of a result: the strongest of its indexes, whatever their names */
import { TableField } from 'common/interfaces/antares';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_result_keys';

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} keys of the columns of a result`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const drop = () => client.raw(`DROP TABLE ${table()}`).catch((): null => null);

      beforeAll(async () => {
         client = await engine.connect();
         await drop();
         await client.raw(`CREATE TABLE ${table()} (${q('id')} INTEGER NOT NULL PRIMARY KEY, ${q('code')} INTEGER NOT NULL, ${q('kind')} INTEGER, ${q('note')} INTEGER)`);
         // SQLite wants the schema before the name of the index, not of the table
         const isSqlite = engine.name === 'sqlite';
         const index = (name: string, column: string, unique = '') =>
            client.raw(`CREATE ${unique} INDEX ${isSqlite ? `${q(schema)}.` : ''}${q(name)} ON ${isSqlite ? q(TABLE) : table()} (${q(column)})`);
         // The weaker index is the first both by name and, created last, in the list of SQLite
         await index('it_z_code', 'code', 'UNIQUE');
         await index('it_a_code', 'code');
         await index('it_a_id', 'id');
         await index('it_a_kind', 'kind');
      });

      afterAll(async () => {
         if (!client) return;
         await drop();
         await client.destroy();
      });

      it('is the strongest one', async () => {
         const { fields } = await client.raw(`SELECT * FROM ${table()}`, { nest: true, details: true, schema });
         expect(fields.map((field: TableField) => [field.name, field.key || null]))
            .toEqual([['id', 'pri'], ['code', 'uni'], ['kind', 'mul'], ['note', null]]);
      });
   });
}
