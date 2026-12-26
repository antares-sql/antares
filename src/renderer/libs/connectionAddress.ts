import { ConnectionParams } from 'common/interfaces/antares';
import { isSocketHost } from 'common/libs/socketHost';

type Address = Partial<Pick<ConnectionParams, 'host' | 'port' | 'databasePath'>>;

/** Server of a connection: host:port, or the path of its socket */
export const serverAddress = ({ host, port }: Address): string => {
   if (!host) return '';
   return port && !isSocketHost(host) ? `${host}:${port}` : host;
};

/** Where a connection points, in short: its server, or the file name of a file database */
export const connectionAddress = (c: Address): string => c.databasePath ? c.databasePath.split(/[\\/]/).pop() : serverAddress(c);
