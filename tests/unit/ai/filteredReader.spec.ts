import { describe, expect, it } from 'vitest';

import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { AiTableDescription, clientStructureReader, filteredReader, StructureReader } from '../../../src/main/libs/ai/mcp/structureReader';
import { fakeReader } from './fakeReader';

const table = (schema: string, name: string, fks: AiTableDescription['foreignKeys'] = []): AiTableDescription => ({
   schema,
   name,
   type: 'table',
   comment: '',
   columns: [{ name: 'id', type: 'INT', nullable: false, default: null, key: 'pri', comment: '' }],
   indexes: [{ name: 'PRIMARY', type: 'PRIMARY', columns: ['id'] }],
   foreignKeys: fks,
   ddl: null
});

const reader = (): StructureReader => fakeReader([
   table('shop', 'users'),
   table('shop', 'orders', [
      { name: 'fk_user', columns: ['user_id'], refSchema: 'shop', refTable: 'users', refColumns: ['id'] },
      { name: 'fk_product', columns: ['product_id'], refSchema: 'shop', refTable: 'products', refColumns: ['id'] }
   ]),
   table('shop', 'products')
]);

const policy = resolveAiPolicy({ preset: 'development', excludedTables: ['shop.users'] });

describe('clientStructureReader', () => {
   it('never passes an unknown schema to the client', async () => {
      const requested: string[][] = [];
      const client = {
         _client: 'mysql',
         getStructure: async (schemas: Set<string>) => {
            requested.push([...schemas]);
            return [{ name: 'shop', tables: [{ name: 'orders', type: 'table' }] }];
         }
      } as never;
      const r = clientStructureReader(client);
      expect(await r.listTables('shop\' OR \'1\'=\'1')).toEqual([]);
      expect(await r.describeTable('x`; DROP TABLE t; --', 'orders')).toBeNull();
      expect(requested.every(set => set.length === 0 || set.every(s => s === 'shop'))).toBe(true);
      expect((await r.listTables('shop')).map(t => t.name)).toEqual(['orders']);
   });
});

describe('filteredReader', () => {
   it('hides excluded tables from list', async () => {
      const names = (await filteredReader(reader(), policy).listTables('shop')).map(t => t.name);
      expect(names).toEqual(['orders', 'products']);
   });

   it('describe of excluded table is null', async () => {
      expect(await filteredReader(reader(), policy).describeTable('shop', 'USERS')).toBeNull();
   });

   it('drops foreign keys to excluded tables', async () => {
      const orders = await filteredReader(reader(), policy).describeTable('shop', 'orders');
      expect(orders.foreignKeys.map(fk => fk.name)).toEqual(['fk_product']);
   });

   it('passes everything through without exclusions', async () => {
      const r = filteredReader(reader(), resolveAiPolicy({ preset: 'development' }));
      expect(await r.listTables('shop')).toHaveLength(3);
      expect(await r.listSchemas()).toEqual(['shop']);
   });
});
