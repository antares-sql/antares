/**
 * export: the user refuses to replace an existing file. The answer must be an error envelope
 * (`status`), like every other answer the export modal reads.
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

describe('export over an existing file', () => {
   it('answers with an error envelope when the user does not replace it', async () => {
      const my = offlineClient('mysql');
      vi.spyOn(my as never as { getDbConfig: () => Promise<unknown> }, 'getDbConfig').mockResolvedValue({});
      const connections: Record<string, DatabaseClient> = { my };
      const ipc = fakeIpc();
      schema(connections, ipc.ipc);

      // This file exists: the handler asks whether to replace it
      const result = await ipc.invoke('export', { uid: 'my', type: 'mysql', tables: [], outputFile: __filename });

      expect(showMessageBox).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ status: 'error', response: 'Operation aborted' });
   });
});
