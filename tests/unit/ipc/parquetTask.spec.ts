/** The Parquet export of a tab is a background task: in the list, cancelled from there like the others */
import { describe, expect, it, vi } from 'vitest';

import tables from '../../../src/main/ipc-handlers/tables';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { TaskRegistry } from '../../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../../helpers/fakeIpc';

vi.mock('electron', () => ({ ipcMain: {} }));

function setup () {
   let fail: (err: Error) => void = null;
   let succeed: (rows: number) => void = null;
   const client = {
      _client: 'duckdb',
      exportParquet: vi.fn(() => new Promise((resolve, reject) => {
         succeed = resolve;
         fail = reject;
      })),
      killTabQuery: vi.fn(async () => fail(new Error('INTERRUPT'))),
      destroyConnectionToCommit: vi.fn(async () => undefined)
   };
   const registry = new TaskRegistry();
   const ipc = fakeIpc();
   tables({ d: client as never as DatabaseClient }, ipc.ipc, registry);
   return { ipc, registry, client, succeed: (rows: number) => succeed(rows) };
}

const params = {
   uid: 'd',
   taskId: 'p1',
   file: `${__filename}.does-not-exist.parquet`,
   overwrite: false,
   tabUid: 'tab1',
   schema: 'main',
   source: { type: 'query', query: 'SELECT * FROM t' }
};

describe('Parquet export task', () => {
   it('is in the registry while it runs and completes there', async () => {
      const { ipc, registry, succeed } = setup();
      const result = ipc.invoke('export-parquet', params);
      await vi.waitFor(() => expect(registry.get('p1')).toBeDefined());
      expect(registry.get('p1')).toMatchObject({ kind: 'parquet-export', uid: 'd', schema: 'main', file: params.file, status: 'running' });
      succeed(42);
      await expect(result).resolves.toEqual({ status: 'success', response: 42 });
      expect(registry.get('p1')).toMatchObject({ status: 'completed', progress: { rows: 42 } });
   });

   it('cancelled from the registry: kills the query of its tab and ends as cancelled', async () => {
      const { ipc, registry, client } = setup();
      const result = ipc.invoke('export-parquet', params);
      await vi.waitFor(() => expect(registry.get('p1')).toBeDefined());
      expect(registry.cancel('p1')).toBe(true);
      await expect(result).resolves.toMatchObject({ status: 'error' });
      expect(client.killTabQuery).toHaveBeenCalledWith('tab1');
      expect(registry.get('p1').status).toBe('cancelled');
   });

   it('the exported table of a table tab is in use', async () => {
      const { ipc, registry, client } = setup();
      (client as unknown as { select: unknown }).select = () => ({ schema: () => ({ from: () => ({ toSQL: () => 'SELECT 1' }) }) });
      (client as unknown as { dialect: unknown }).dialect = { quoteIdentifier: (s: string) => s };
      ipc.invoke('export-parquet', { ...params, source: { type: 'table', schema: 'main', table: 'orders' } });
      await vi.waitFor(() => expect(registry.get('p1')).toBeDefined());
      expect(registry.get('p1')).toMatchObject({ tables: ['orders'], busy: [{ uid: 'd', schema: 'main', table: 'orders', use: 'export' }] });
   });

   it('says when it runs in the open transaction of its tab (manual commit)', async () => {
      const { ipc, registry, succeed } = setup();
      const result = ipc.invoke('export-parquet', { ...params, autocommit: false });
      await vi.waitFor(() => expect(registry.get('p1')).toBeDefined());
      expect(registry.get('p1').tabTransaction).toBe(true);
      succeed(1);
      await result;

      const other = setup();
      const second = other.ipc.invoke('export-parquet', { ...params, autocommit: true });
      await vi.waitFor(() => expect(other.registry.get('p1')).toBeDefined());
      expect(other.registry.get('p1').tabTransaction).toBe(false);
      other.succeed(1);
      await second;
   });
});
