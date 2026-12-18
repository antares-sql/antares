import { ipcMain } from 'electron';

import { DatabaseClient, requireCapability } from '../libs/db/core/contracts';
import { createHandle, IpcMainLike } from './handle';

export default (connections: Record<string, DatabaseClient>, ipc: IpcMainLike = ipcMain) => {
   const handle = createHandle(ipc);

   handle('get-sequence-informations', async (params) => {
      return await requireCapability(connections[params.uid], 'sequences').getSequenceInformations(params);
   });

   handle('create-sequence', async (params) => {
      await requireCapability(connections[params.uid], 'sequences').createSequence(params.sequence);
   });

   handle('alter-sequence', async (params) => {
      await requireCapability(connections[params.uid], 'sequences').alterSequence(params);
   });

   handle('drop-sequence', async (params) => {
      await requireCapability(connections[params.uid], 'sequences').dropSequence(params);
   });
};
