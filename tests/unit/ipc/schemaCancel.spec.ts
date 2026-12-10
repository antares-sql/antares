/**
 * export / import-sql cancelled by the user (declining to replace the output file, or aborting a running
 * operation): a choice, not an error. The answer is a cancelled operation, which the modals show as
 * aborted without an error notification.
 */
import { describe, expect, it, vi } from 'vitest';

import schema from '../../../src/main/ipc-handlers/schema';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { fakeIpc } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';

const showMessageBox = vi.fn(async () => ({ response: 0 })); // 0 = Cancel

vi.mock('electron', () => ({
   app: { getPath: () => '' },
   dialog: { showMessageBox: () => showMessageBox() },
   ipcMain: {}
}));

/** A worker thread whose operation is aborted by the user as soon as it starts */
vi.mock('worker_threads', async () => {
   const { EventEmitter: Emitter } = await import('events');
   class Worker extends Emitter {
      postMessage (message: { type: string }) {
         if (message.type === 'init') setTimeout(() => this.emit('message', { type: 'cancel' }), 0);
      }

      terminate () {
         return Promise.resolve(0);
      }
   }
   return { Worker };
});

function setup () {
   const my = offlineClient('mysql');
   vi.spyOn(my as never as { getDbConfig: () => Promise<unknown> }, 'getDbConfig').mockResolvedValue({});
   const connections: Record<string, DatabaseClient> = { my };
   const ipc = fakeIpc();
   schema(connections, ipc.ipc);
   return ipc;
}

const cancelled = { status: 'success', response: { cancelled: true } };

describe('cancelled export and import', () => {
   it('export: declining to replace an existing file', async () => {
      // This file exists: the handler asks whether to replace it
      const result = await setup().invoke('export', { uid: 'my', type: 'mysql', tables: [], outputFile: __filename });
      expect(showMessageBox).toHaveBeenCalledTimes(1);
      expect(result).toEqual(cancelled);
   });

   it('export: aborting while it runs', async () => {
      const outputFile = `${__filename}.does-not-exist.sql`;
      await expect(setup().invoke('export', { uid: 'my', type: 'mysql', tables: [], outputFile })).resolves.toEqual(cancelled);
   });

   it('import: aborting while it runs', async () => {
      await expect(setup().invoke('import-sql', { uid: 'my', type: 'mysql', file: 'dump.sql' })).resolves.toEqual(cancelled);
   });
});
