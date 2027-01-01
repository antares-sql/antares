import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { connectionStringValues } from 'common/libs/connectionString';
import { isSocketHost } from 'common/libs/socketHost';
import * as fs from 'fs';
import * as os from 'os';

import { isFlatpak } from './ProxyCommandBridge';

/** Injected in the tests */
export interface SocketDeps {
   home: string;
   exists: (path: string) => boolean;
   /** The app sees only a part of the file system */
   isSandboxed: boolean;
}

const nodeSocketDeps = (): SocketDeps => ({
   home: os.homedir(),
   exists: fs.existsSync,
   isSandboxed: isFlatpak() || !!process.env.SNAP
});

export interface SocketParams {
   /** Path shown to the user; for PostgreSQL the folder of the socket, as its driver wants it */
   host: string;
   port: number;
   /** Path of the socket, for the drivers that want it apart from the host */
   socketPath?: string;
}

export const SOCKET_WITH_SSH = 'The host is a local socket: it can\'t be reached through the SSH tunnel. Turn off the tunnel, or use the host name and port of the server';

const POSTGRES_SOCKET = /^(.*)\/\.s\.PGSQL\.(\d+)$/;

/** Host and port of a connection to a local socket. Null when the host is a server */
export function socketParams (
   conn: Pick<ConnectionParams, 'client' | 'host' | 'port' | 'ssh' | 'connString'>,
   deps: SocketDeps = nodeSocketDeps()
): SocketParams | null {
   const { socketConnection } = customizations[conn.client];
   // The host of the connection string replaces the one of the connection
   if (!socketConnection || !isSocketHost(conn.host) || (customizations[conn.client].connectionString && connectionStringValues(conn.connString).host)) return null;
   if (conn.ssh)
      throw new Error(SOCKET_WITH_SSH);

   const host = conn.host.trim().replace(/^~(?=\/)/, () => deps.home);
   let params: SocketParams;
   let file = host;

   if (socketConnection === 'folder') {
      const [, folder, port] = host.match(POSTGRES_SOCKET) ?? [null, host.replace(/(?<=.)\/+$/, ''), conn.port];
      params = { host: folder || '/', port: +port };
      file = `${folder}/.s.PGSQL.${port}`;
   }
   else params = { host, port: +conn.port, socketPath: host };

   // Asking if a named pipe exists would open it
   if (!host.startsWith('\\') && !deps.exists(file)) {
      throw new Error(`Socket "${file}" not found. ${deps.isSandboxed
         ? 'Antares is installed as a Flatpak or Snap package, which can\'t see most of the folders outside your home: use the host name and port of the server, or another package'
         : 'Check the path, and that the server is running'}`);
   }
   return params;
}
