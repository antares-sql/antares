import { describe, expect, it, vi } from 'vitest';

import { listConnectionTables } from '../../../src/main/libs/ai/connectionTables';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';

const structure = [
   { name: 'shop', tables: [{ name: 'orders', type: 'table' }, { name: 'sales', type: 'VIEW' }] },
   { name: 'crm', tables: [{ name: 'users', type: 'table' }] }
];

const fakeClient = () => ({
   connect: vi.fn(async () => undefined),
   destroy: vi.fn(),
   getStructure: vi.fn(async (schemas: Set<string>) => schemas.size ? structure.filter(s => schemas.has(s.name)) : structure)
});

const conn = { uid: 'c1', client: 'pg' } as never;

describe('AI: tables of a connection for the exclusion list', () => {
   it('connects just for the list and disconnects', async () => {
      const client = fakeClient();
      const tables = await listConnectionTables(conn, {}, () => client as unknown as DatabaseClient);
      expect(tables).toEqual([
         { schema: 'shop', name: 'orders', type: 'table' },
         { schema: 'shop', name: 'sales', type: 'view' },
         { schema: 'crm', name: 'users', type: 'table' }
      ]);
      expect(client.connect).toHaveBeenCalledOnce();
      expect(client.destroy).toHaveBeenCalledOnce();
   });

   it('reuses the open connection and leaves it open', async () => {
      const client = fakeClient();
      const factory = vi.fn();
      await listConnectionTables(conn, { c1: client as unknown as DatabaseClient }, factory);
      expect(factory).not.toHaveBeenCalled();
      expect(client.connect).not.toHaveBeenCalled();
      expect(client.destroy).not.toHaveBeenCalled();
   });

   it('disconnects when the connection fails', async () => {
      const client = fakeClient();
      client.connect.mockRejectedValueOnce(new Error('auth failed'));
      await expect(listConnectionTables(conn, {}, () => client as unknown as DatabaseClient)).rejects.toThrow('auth failed');
      expect(client.destroy).toHaveBeenCalledOnce();
   });
});
