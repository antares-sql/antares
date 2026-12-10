/**
 * export: the user refuses to replace an existing file. That is a choice, not an error:
 * the answer is a cancelled export, which the modal shows as aborted without an error notification.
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
   it('answers as cancelled, not as an error, when the user does not replace it', async () => {
      const my = offlineClient('mysql');
      vi.spyOn(my as never as { getDbConfig: () => Promise<unknown> }, 'getDbConfig').mockResolvedValue({});
      const connections: Record<string, DatabaseClient> = { my };
      const ipc = fakeIpc();
      schema(connections, ipc.ipc);

      // This file exists: the handler asks whether to replace it
      const result = await ipc.invoke('export', { uid: 'my', type: 'mysql', tables: [], outputFile: __filename });

      expect(showMessageBox).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ status: 'success', response: { cancelled: true } });
   });
});
