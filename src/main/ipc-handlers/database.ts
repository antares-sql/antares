import { AttachDatabaseParams } from 'common/interfaces/attachedDatabases';
import { LoadExtensionParams } from 'common/interfaces/extensions';
import { ipcMain } from 'electron';

import { DatabaseClient, requireCapability } from '../libs/db/core/contracts';
import { createHandle, IpcMainLike } from './handle';

export default (connections: Record<string, DatabaseClient>, ipc: IpcMainLike = ipcMain) => {
   const handle = createHandle(ipc);

   handle('get-databases', async (uid) => {
      return await requireCapability(connections[uid], 'databases').getDatabases();
   });

   handle('create-database', ({ uid, name }: { uid: string; name: string }) =>
      requireCapability(connections[uid], 'databaseCreation').createDatabase({ name }));

   handle('get-attached-databases', (uid: string) => requireCapability(connections[uid], 'attachDatabases').getAttachedDatabases());

   handle('attach-database', ({ uid, ...params }: { uid: string } & AttachDatabaseParams) =>
      requireCapability(connections[uid], 'attachDatabases').attachDatabase(params));

   handle('detach-database', ({ uid, name }: { uid: string; name: string }) =>
      requireCapability(connections[uid], 'attachDatabases').detachDatabase({ name }));

   handle('get-extensions', (uid: string) => requireCapability(connections[uid], 'extensions').getExtensions());

   handle('load-extension', ({ uid, ...params }: { uid: string } & LoadExtensionParams) =>
      requireCapability(connections[uid], 'extensions').loadExtension(params));
};
