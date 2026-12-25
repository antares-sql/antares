/**
 * Every destructive action on a table or schema goes through the one check of the elements in use:
 * while a task uses them, the main process refuses it without touching the database.
 */
import { describe, expect, it, vi } from 'vitest';

import schema from '../../../src/main/ipc-handlers/schema';
import tables from '../../../src/main/ipc-handlers/tables';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { GUARDED_CHANNELS } from '../../../src/main/libs/tasks/busyGuard';
import { TaskRegistry } from '../../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';
import { buildFixtures, engineTypes } from '../clients/fixtures';
import { captureRaw } from '../helpers/captureSql';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));

const params: Record<string, Record<string, unknown>> = {
   'alter-table': { ...buildFixtures(engineTypes.mysql).alterTable, uid: 'my', schema: 's', table: 't' },
   'truncate-table': { uid: 'my', schema: 's', table: 't' },
   'drop-table': { uid: 'my', schema: 's', table: 't' },
   'update-table-cell': { uid: 'my', schema: 's', table: 't', primary: 'id', id: 1, field: 'a', type: 'VARCHAR', content: 'x', row: {} },
   'update-table-rows': { uid: 'my', schema: 's', table: 't', primary: 'id', rows: [{ id: 1, orgRow: { id: 1 }, cells: [{ field: 'a', type: 'VARCHAR', content: 'x' }] }] },
   'delete-table-rows': { uid: 'my', schema: 's', table: 't', primary: 'id', rows: [{ id: 1 }] },
   'insert-table-fake-rows': { uid: 'my', schema: 's', table: 't', row: {}, repeat: 1, fields: {} },
   'import-table-file': { uid: 'my', schema: 's', table: 't', row: {}, fields: {}, locale: 'en', file: { file: 'x.csv' } },
   'update-schema': { uid: 'my', name: 's' },
   'delete-schema': { uid: 'my', database: 's' }
};

function setup () {
   const my = offlineClient('mysql');
   const capture = captureRaw(my as never);
   const registry = new TaskRegistry();
   const ipc = fakeIpc();
   const connections: Record<string, DatabaseClient> = { my };
   tables(connections, ipc.ipc, registry);
   schema(connections, ipc.ipc, registry);
   return { ipc, registry, capture };
}

describe('elements in use', () => {
   it('every guarded channel has a case here', () => {
      expect(Object.keys(GUARDED_CHANNELS).sort()).toEqual(Object.keys(params).sort());
   });

   it.each(Object.keys(params))('%s is refused while a SQL import runs in the schema', async channel => {
      const { ipc, registry, capture } = setup();
      registry.start({ kind: 'import-sql', uid: 'my', schema: 's', busy: [{ uid: 'my', schema: 's', use: 'import-schema' }] }, { cancel: () => null });
      const result = await ipc.invoke(channel, params[channel]) as { status: string; response: string };
      expect(result.status).toBe('error');
      expect(result.response).toContain('in use by a running import-sql task');
      expect(capture.sql).toEqual([]);
   });

   it.each(Object.keys(params))('%s runs once the task ended', async channel => {
      const { ipc, registry, capture } = setup();
      const task = registry.start({ kind: 'import-sql', uid: 'my', schema: 's', busy: [{ uid: 'my', schema: 's', use: 'import-schema' }] }, { cancel: () => null });
      registry.finish(task.id, 'completed');
      const result = await ipc.invoke(channel, params[channel]) as { response?: unknown };
      expect(String(result?.response ?? '')).not.toContain('in use');
      // The file import stops earlier, at the missing file
      if (channel !== 'import-table-file') expect(capture.sql.length).toBeGreaterThan(0);
   });

   it('rows of an exported table can still change', async () => {
      const { ipc, registry, capture } = setup();
      registry.start({ kind: 'export', uid: 'my', schema: 's', busy: [{ uid: 'my', schema: 's', table: 't', use: 'export' }] }, { cancel: () => null });
      await ipc.invoke('delete-table-rows', params['delete-table-rows']);
      expect(capture.sql.length).toBeGreaterThan(0);
      const dropped = await ipc.invoke('drop-table', params['drop-table']) as { status: string };
      expect(dropped.status).toBe('error');
   });
});
