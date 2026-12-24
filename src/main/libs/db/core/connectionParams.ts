import * as antares from 'common/interfaces/antares';
import * as fs from 'fs';
import { SslOptions } from 'mysql2';

import { nodeSshConfigDeps, SshAuthMethod, SshConfigDeps, sshParamsFromConfig } from './sshConfigTunnel';

export interface SshParams {
   host: string;
   username: string;
   password: string;
   port: number;
   privateKey?: string;
   passphrase: string;
   keepaliveInterval?: number;
   /** Attempts in order (connections that read ~/.ssh/config): replaces password and key */
   authHandler?: SshAuthMethod[];
   /** Command carrying the connection (ProxyCommand of ~/.ssh/config), on the first hop only */
   proxyCommand?: string;
   /** Jump hosts, first one first (ProxyJump of ~/.ssh/config) */
   jumps?: SshParams[];
}

export interface ClientConnectionParams {
   host: string;
   port: number;
   user: string;
   password: string;
   authType?: string;
   domain?: string;
   tenantId?: string;
   // eslint-disable-next-line camelcase
   application_name: string;
   readonly: boolean;
   /** Loads table sizes in getStructure() (MySQL/MariaDB) */
   showTableSize: boolean;
   connectionString?: string;
   database: string;
   schema: string;
   databasePath: string;
   ssl?: SslOptions;
   ssh?: SshParams;
}

/** Reads the content of key/certificate files. Injected to keep the conversion pure */
export type ReadTextFile = (path: string) => string;

const readTextFile: ReadTextFile = path => fs.readFileSync(path).toString();

/**
 * Converts the connection saved by the UI into the params of a database client
 * (used by both "test connection" and "connect").
 */
export function buildClientParams (
   conn: antares.ConnectionParams,
   readFile: ReadTextFile = readTextFile,
   sshConfigDeps: () => SshConfigDeps = nodeSshConfigDeps
): ClientConnectionParams {
   const params: ClientConnectionParams = {
      host: conn.host,
      port: +conn.port,
      user: conn.user,
      password: conn.password,
      authType: conn.authType,
      domain: conn.domain,
      tenantId: conn.tenantId,
      application_name: 'Antares SQL',
      readonly: conn.readonly,
      showTableSize: !!conn.showTableSize,
      connectionString: conn.connString,
      database: conn.database || '',
      schema: conn.schema || '',
      databasePath: conn.databasePath || '',
      ssl: undefined,
      ssh: undefined
   };

   if (conn.ssl) {
      params.ssl = {
         key: conn.key ? readFile(conn.key) : null,
         cert: conn.cert ? readFile(conn.cert) : null,
         ca: conn.ca ? readFile(conn.ca) : null,
         ciphers: conn.ciphers,
         rejectUnauthorized: !conn.untrustedConnection
      };
   }

   const keepaliveInterval = conn.sshKeepAliveInterval ? conn.sshKeepAliveInterval * 1000 : undefined;

   if (conn.ssh && conn.sshUseConfig)
      params.ssh = sshParamsFromConfig(conn, keepaliveInterval, sshConfigDeps());
   else if (conn.ssh) {
      params.ssh = {
         host: conn.sshHost,
         username: conn.sshUser,
         password: conn.sshPass,
         port: conn.sshPort ? conn.sshPort : 22,
         privateKey: conn.sshKey ? readFile(conn.sshKey) : undefined,
         passphrase: conn.sshPassphrase,
         keepaliveInterval
      };
   }

   return params;
}
