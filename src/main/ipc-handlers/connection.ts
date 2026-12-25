import * as antares from 'common/interfaces/antares';
import { ipcMain } from 'electron';
import * as fs from 'fs';

import { buildClientParams } from '../libs/db/core/connectionParams';
import { DatabaseClient } from '../libs/db/core/contracts';
import { listSshHosts, loadSshConfig } from '../libs/db/core/sshConfigFile';
import { previewSshHost, SshConnectionFields } from '../libs/db/core/sshConfigTunnel';
import { createClient, loadEngine } from '../libs/db/EngineRegistry';
import { validateSender } from '../libs/misc/validateSender';
import { createHandle, IpcMainLike } from './handle';

const isAborting: Record<string, boolean> = {};

/** Closes a client (pool, tab connections, SSH tunnel) without letting a closing error replace the real one */
const closeQuietly = (client: DatabaseClient | undefined) => {
   try {
      Promise.resolve(client?.destroy()).catch((): void => undefined);
   }
   catch (_) {}
};

export default (
   connections: Record<string, DatabaseClient>,
   ipc: IpcMainLike = ipcMain,
   /** Called after a workspace disconnects (e.g. to stop its AI agent session) */
   onDisconnect?: (uid: string) => void
) => {
   ipc.handle('test-connection', async (event, conn: antares.ConnectionParams) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      let isLocalAborted = false;
      const abortChecker = setInterval(() => { // Intercepts abort request
         if (isAborting[conn.uid]) {
            isAborting[conn.uid] = false;
            isLocalAborted = true;
            clearInterval(abortChecker);
         }
      }, 50);

      let connection: DatabaseClient;
      try {
         const params = buildClientParams(conn);

         connection = await createClient({
            uid: conn.uid,
            client: conn.client,
            params
         });

         await connection.connect();
         if (isLocalAborted) {
            connection.destroy();
            return;
         }

         await connection.ping();

         connection.destroy();
         clearInterval(abortChecker);

         return { status: 'success' };
      }
      catch (error) {
         clearInterval(abortChecker);
         // A failed connect or ping may leave a pool or an SSH tunnel open
         closeQuietly(connection);
         if (error instanceof AggregateError)
            throw new Error(error.errors.reduce((acc, curr) => acc +' | '+ curr.message, ''));
         else if (!isLocalAborted)
            return { status: 'error', response: error.toString() };
         else
            return { status: 'abort', response: 'Connection aborted' };
      }
   });

   ipc.handle('check-connection', async (event, uid) => {
      return uid in connections;
   });

   ipc.handle('connect', async (event, conn: antares.ConnectionParams) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      let isLocalAborted = false;
      const abortChecker = setInterval(() => { // Intercepts abort request
         if (isAborting[conn.uid]) {
            isAborting[conn.uid] = false;
            isLocalAborted = true;
            clearInterval(abortChecker);
         }
      }, 50);

      let connection: DatabaseClient;
      try {
         const params = buildClientParams(conn);

         connection = await createClient({
            uid: conn.uid,
            client: conn.client,
            params,
            poolSize: conn.singleConnectionMode ? 0 : 5
         });

         await connection.connect();
         if (isLocalAborted) {
            connection.destroy();
            return { status: 'abort', response: 'Connection aborted' };
         }

         // The server version is a property of the connection (customizations, DDL); not fatal if unreadable:
         // the renderer asks it again with get-version and reports the error
         await connection.loadServerVersion().catch((): null => null);

         const structure = await connection.getStructure(new Set());
         if (isLocalAborted) {
            connection.destroy();
            return { status: 'abort', response: 'Connection aborted' };
         }

         // Connecting again a workspace still connected: the previous client would stay open
         const previous = connections[conn.uid];
         connections[conn.uid] = connection;
         if (previous && previous !== connection) {
            closeQuietly(previous);
            onDisconnect?.(conn.uid); // e.g. the AI session reads the structure through the old client
         }
         clearInterval(abortChecker);

         return { status: 'success', response: structure };
      }
      catch (err) {
         clearInterval(abortChecker);
         // e.g. connected but the structure could not be read: don't leave the pool or the SSH tunnel open
         if (connection && connections[conn.uid] !== connection) closeQuietly(connection);

         if (!isLocalAborted)
            return { status: 'error', response: err.toString() };
         else
            return { status: 'abort', response: 'Connection aborted' };
      }
   });

   // A file already there is never replaced, whatever the user answered to the system dialog
   createHandle(ipc)('create-database-file', async ({ client, databasePath }: { client: antares.ClientCode; databasePath: string }) => {
      if (fs.existsSync(databasePath)) return 'exists';
      await (await loadEngine(client)).createDatabaseFile(databasePath);
      return 'created';
   });

   // ~/.ssh/config: Host aliases to suggest, and what an alias resolves to (read again on each call)
   createHandle(ipc)('ssh-config-hosts', () => listSshHosts(loadSshConfig()));
   createHandle(ipc)('ssh-config-preview', (conn: SshConnectionFields) => previewSshHost(conn));

   ipc.on('abort-connection', (event, uid) => {
      isAborting[uid] = true;
   });

   ipc.handle('disconnect', (event, uid) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };

      const client = connections[uid];
      if (!client) return;
      delete connections[uid];
      closeQuietly(client);
      onDisconnect?.(uid);
   });
};
