import { ConnectionParams } from 'common/interfaces/antares';

/** Where a connection points, in short: host:port, or the file name of a file database */
export const connectionAddress = (c: Partial<Pick<ConnectionParams, 'host' | 'port' | 'databasePath'>>): string => {
   if (c.databasePath) return c.databasePath.split(/[\\/]/).pop();
   if (!c.host) return '';
   return c.port ? `${c.host}:${c.port}` : c.host;
};
