import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { parse } from 'pg-connection-string';

/** What a connection string can say instead of the fields of the connection */
export interface ConnectionStringValues {
   host?: string;
   port?: number;
   user?: string;
   password?: string;
   database?: string;
}

/** An address, or the folder of a socket. The parser reads anything else too, but with a host that doesn't exist */
export const isConnectionString = (text: string) => /^(?:[a-z][\w+.-]*:)?\/|^\?/i.test(text.trim());

/** Options that read files, or write warnings: they say nothing about the fields */
const SSL_OPTIONS = /([?&])(?:ssl\w*|uselibpqcompat)=[^&]*/gi;

/**
 * Values of a PostgreSQL connection string, only the ones it has: they win over the fields of the connection, that are
 * used for the others. Empty while the string is being written and can't be read.
 */
export function connectionStringValues (text: string | null | undefined): ConnectionStringValues {
   if (!text || !isConnectionString(text)) return {};
   try {
      const { host, port, user, password, database } = parse(text.trim().replace(SSL_OPTIONS, '$1'));
      return {
         ...(host ? { host } : {}),
         ...(+port ? { port: +port } : {}),
         ...(user ? { user } : {}),
         ...(password ? { password } : {}),
         ...(database ? { database } : {})
      };
   }
   catch (_) {
      return {};
   }
}

/** The connection with the values it really uses: to show where it goes, never to save it */
export function withConnectionString <T extends ConnectionParams> (connection: T): T {
   if (!customizations[connection.client]?.connectionString) return connection;
   const { database, ...values } = connectionStringValues(connection.connString);
   return { ...connection, ...values, ...(database && !connection.isDatabaseSwitched ? { database } : {}) };
}
