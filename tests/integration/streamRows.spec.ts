/**
 * Rows of a query read in blocks on every engine: the same values and column types as raw(), in blocks of at most
 * 1,000 rows, and a loop stopped early leaves the connection of the tab usable.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RowsBatch } from '../../src/main/libs/db/core/contracts';
import { EngineName, getTestEngines } from './helpers/engines';

const TABLE = 'it_stream_rows';
const ROWS = 2100;
const TAB = 'it-stream-tab';

const ddl: Record<EngineName, string[]> = {
   mysql: ['INT', 'VARCHAR(50)', 'DECIMAL(10,2)', 'DATE', 'DATETIME', 'BLOB'],
   maria: ['INT', 'VARCHAR(50)', 'DECIMAL(10,2)', 'DATE', 'DATETIME', 'BLOB'],
   pg: ['INTEGER', 'VARCHAR(50)', 'NUMERIC(10,2)', 'DATE', 'TIMESTAMP', 'BYTEA'],
   sqlite: ['INTEGER', 'TEXT', 'NUMERIC', 'DATE', 'DATETIME', 'BLOB'],
   firebird: ['INTEGER', 'VARCHAR(50)', 'DECIMAL(10,2)', 'DATE', 'TIMESTAMP', 'BLOB SUB_TYPE BINARY'],
   mssql: ['INT', 'NVARCHAR(50)', 'DECIMAL(10,2)', 'DATE', 'DATETIME2', 'VARBINARY(MAX)'],
   duckdb: ['INTEGER', 'VARCHAR', 'DECIMAL(10,2)', 'DATE', 'TIMESTAMP', 'BLOB']
};
const names = ['id', 'name', 'price', 'born', 'created', 'data'];

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} rows read in blocks`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const query = () => `SELECT ${names.map(q).join(', ')} FROM ${table()} ORDER BY ${q('id')}`;
      const params = () => ({ query: query(), schema, tabUid: TAB });

      const read = async () => {
         const batches: RowsBatch[] = [];
         for await (const batch of client.streamRows(params())) batches.push(batch);
         return batches;
      };

      beforeAll(async () => {
         client = await engine.connect();
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         const columns = names.map((name, i) => `${q(name)} ${ddl[engine.name][i]}${i === 0 ? ' NOT NULL PRIMARY KEY' : ''}`);
         await client.raw(`CREATE TABLE ${table()} (${columns.join(', ')})`);

         const values = Array.from({ length: ROWS }, (_, i) => {
            const id = i + 1;
            if (id % 7 === 0) return `(${id}, NULL, NULL, NULL, NULL, NULL)`;
            const literals = [
               client.dialect.quoteString(`name ${id}`),
               `${id}.25`,
               client.dialect.quoteString('2020-01-15'),
               client.dialect.quoteString('2024-05-01 10:30:00'),
               client.dialect.literals.blob(Buffer.from([0, id % 256, 255]))
            ];
            return `(${id}, ${literals.join(', ')})`;
         });
         const insert = `INSERT INTO ${table()} (${names.map(q).join(', ')}) VALUES `;
         const statements = client.dialect.multiRowInsert
            ? Array.from({ length: Math.ceil(ROWS / 500) }, (_, i) => insert + values.slice(i * 500, (i + 1) * 500).join(', '))
            : client.dialect.statementBlocks(values.map(value => insert + value));
         for (const sql of statements) await client.raw(sql, { split: false });
      });

      afterAll(async () => {
         if (client) {
            await client.destroyConnectionToCommit(TAB);
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('gives the rows of raw() in blocks of at most 1,000, with the same column types', async () => {
         const expected = await client.raw(query(), { schema, tabUid: TAB });
         const batches = await read();

         expect(batches.length).toBeGreaterThanOrEqual(3);
         expect(batches.every(batch => batch.rows.length <= 1000)).toBe(true);
         expect(batches.flatMap(batch => batch.rows)).toEqual(expected.rows.map((row: object) => Object.values(row)));
         expect(batches[0].fields.map(field => [field.name.toLowerCase(), field.type]))
            .toEqual(expected.fields.map((field: { name: string; type: string }) => [field.name.toLowerCase(), field.type]));
      });

      it('gives the columns of an empty result', async () => {
         const batches: RowsBatch[] = [];
         const empty = `SELECT ${names.map(q).join(', ')} FROM ${table()} WHERE ${q('id')} < 0`;
         for await (const batch of client.streamRows({ query: empty, schema, tabUid: TAB })) batches.push(batch);

         expect(batches.flatMap(batch => batch.rows)).toEqual([]);
         expect(batches[0].fields.map(field => field.name.toLowerCase())).toEqual(names);
      });

      it('leaves the connection of the tab usable when the loop stops early', async () => {
         const stream = client.streamRows(params());
         const { value } = await stream.next();
         expect(value.rows.length).toBeGreaterThan(0);
         await stream.return(undefined);
         const { rows } = await client.raw(`SELECT COUNT(*) AS n FROM ${table()}`, { schema, tabUid: TAB });
         expect(Number(Object.values(rows[0])[0])).toBe(ROWS);
      });

      it('stopped early in a result still arriving, keeps the open transaction of the tab', async () => {
         const tabUid = 'it-stream-tx';
         const inTab = { autocommit: false, tabUid, schema };
         await client.raw(`UPDATE ${table()} SET ${q('name')} = 'changed' WHERE ${q('id')} = 1`, inTab);
         // Millions of rows: far more than any buffer of the driver
         const stream = client.streamRows({ query: `SELECT a.${q('id')} FROM ${table()} a, ${table()} b`, ...inTab });
         try {
            await stream.next();
            await stream.return(undefined);
            const { rows } = await client.raw(`SELECT ${q('name')} AS name FROM ${table()} WHERE ${q('id')} = 1`, inTab);
            expect(rows[0].name ?? rows[0].NAME).toBe('changed');
         }
         finally {
            await client.rollbackTab(tabUid).catch((): null => null);
            client.destroyConnectionToCommit(tabUid);
         }
      }, 120000);
   });
}
