/**
 * The AI structure reader reads back tables, columns, indexes and foreign keys on every engine.
 *
 * Run: npm run test:db:up && npm run test:integration -- tests/integration/aiStructureReader.spec.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clientStructureReader, StructureReader } from '../../src/main/libs/ai/mcp/structureReader';
import { getTestEngines } from './helpers/engines';

const PARENT = 'ai_parent';
const CHILD = 'ai_child';

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} AI structure reader`, () => {
      const { schema, types } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      let reader: StructureReader;
      /** Schema name as the engine reports it (Firebird: the database file name) */
      let readerSchema: string;

      const q = (id: string) => (engine.name === 'mysql' || engine.name === 'maria') ? `\`${id}\`` : `"${id}"`;
      const qualified = (id: string) => engine.name === 'firebird' || engine.name === 'sqlite' ? q(id) : `${q(schema)}.${q(id)}`;
      const drop = async (id: string) => {
         try {
            await client.raw(`DROP TABLE ${qualified(id)}`);
         }
         catch (_) {}
      };

      beforeAll(async () => {
         client = await engine.connect();
         await drop(CHILD);
         await drop(PARENT);
         await client.raw(`CREATE TABLE ${qualified(PARENT)} (${q('id')} ${types.int} NOT NULL PRIMARY KEY)`);
         await client.raw(`CREATE TABLE ${qualified(CHILD)} (
            ${q('id')} ${types.int} NOT NULL PRIMARY KEY,
            ${q('parent_id')} ${types.int},
            CONSTRAINT ${q('fk_ai_parent')} FOREIGN KEY (${q('parent_id')}) REFERENCES ${qualified(PARENT)} (${q('id')})
         )`);
         reader = clientStructureReader(client);
         const schemas = await reader.listSchemas();
         readerSchema = schemas.find(s => s.toLowerCase() === schema.toLowerCase()) ??
            (schemas.length === 1 ? schemas[0] : schema);
      });

      afterAll(async () => {
         if (!client) return;
         await drop(CHILD);
         await drop(PARENT);
         await client.destroy();
      });

      it('reports the engine', async () => {
         const info = await reader.engine();
         expect(info.client).toBe(client._client);
         expect(info.version).not.toBe('');
      });

      it('lists the test schema', async () => {
         expect(await reader.listSchemas()).toContain(readerSchema);
      });

      it('lists both tables', async () => {
         const tables = (await reader.listTables(readerSchema)).filter(t => t.name.toLowerCase().startsWith('ai_'));
         expect(tables.map(t => t.name.toLowerCase()).sort()).toEqual([CHILD, PARENT]);
         expect(tables.every(t => t.type === 'table')).toBe(true);
      });

      it('describes columns, primary key and foreign key', async () => {
         const child = await reader.describeTable(readerSchema, CHILD);
         expect(child.columns.map(c => c.name.toLowerCase())).toEqual(['id', 'parent_id']);
         const primary = child.indexes.find(i => i.type.toUpperCase().includes('PRIMARY'));
         expect(primary.columns.map(c => c.toLowerCase())).toEqual(['id']);
         expect(child.foreignKeys).toHaveLength(1);
         expect(child.foreignKeys[0].refTable.toLowerCase()).toBe(PARENT);
         expect(child.foreignKeys[0].columns.map(c => c.toLowerCase())).toEqual(['parent_id']);
         expect(child.foreignKeys[0].refColumns.map(c => c.toLowerCase())).toEqual(['id']);
      });

      it('returns null for a missing table', async () => {
         expect(await reader.describeTable(readerSchema, 'nope')).toBeNull();
      });
   });
}
