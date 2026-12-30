import * as antares from 'common/interfaces/antares';
import { isEntraAuth } from 'common/libs/connectionAuth';
import sql = require('mssql');

import { LostConnectionError } from '../../core/connectionHealth';
import { ConnectionLease, createLease } from '../../core/ConnectionLease';
import { ClientConnectionParams } from '../../core/connectionParams';
import { ScriptTransactions } from '../../core/scriptTransactions';
import { SshTunnel, TUNNEL_HOST } from '../../core/SshTunnel';
import { readExactValues } from './exactValues';

readExactValues();

export type SQLServerParams = ClientConnectionParams & {
   /** Server name checked in the TLS certificate when the host is the local end of an SSH tunnel */
   tlsServerName?: string;
};

/** Authentication of the driver for the method of the connection (common/libs/connectionAuth.ts) */
export function driverAuthentication (params: SQLServerParams): sql.config['authentication'] | undefined {
   switch (params.authType) {
      case 'ntlm':
         return { type: 'ntlm', options: { userName: params.user, password: params.password, domain: params.domain ?? '' } };
      case 'entra-default': // @azure/identity DefaultAzureCredential: Azure CLI, environment variables, managed identity...
         return { type: 'azure-active-directory-default', options: {} };
      case 'entra-service-principal':
         return {
            type: 'azure-active-directory-service-principal-secret',
            options: { clientId: params.user, clientSecret: params.password, tenantId: params.tenantId ?? '' }
         };
      default: // SQL Server login: user and password
         return undefined;
   }
}

/**
 * A connection is a pool: tedious connections are not used directly. The tab pools (autocommit off)
 * and the single connection mode have one connection, so session state (transactions, SET, #temp tables) is kept.
 */
export type SQLServerConnection = sql.ConnectionPool;

/**
 * Connections of a SQL Server client: main pool, the single-connection pools of query tabs
 * with autocommit off, the requests running in each tab (to cancel them) and the SSH tunnel.
 */
export class SQLServerConnections {
   private readonly _params: SQLServerParams;
   private readonly _poolSize?: number;
   private _main?: sql.ConnectionPool;
   private _tunnel?: SshTunnel;
   /** Single-connection pools of query tabs with autocommit off, inside a transaction */
   private readonly _tabConnections = new Map<string, sql.ConnectionPool>();
   /** Request running in each tab, to cancel it */
   private readonly _runningRequests = new Map<string, sql.Request>();
   /** Pools whose connection was closed by the server or the network */
   private readonly _broken = new WeakSet<sql.ConnectionPool>();

   constructor (params: SQLServerParams, poolSize?: number) {
      this._params = params;
      this._poolSize = poolSize;
   }

   /** Transactions started by the scripts of the tabs with autocommit */
   readonly scripts = new ScriptTransactions();

   get main () {
      return this._main;
   }

   get isPool () {
      return !!this._poolSize;
   }

   /**
    * Client params for the export/import workers: they connect through the SSH tunnel of this client,
    * so host and port are the local end of the tunnel
    */
   async getDbConfig (): Promise<SQLServerParams> {
      const params = { ...this._params };

      if (params.ssh) {
         this._tunnel ??= new SshTunnel(params.ssh);
         params.port = await this._tunnel.open(params.host, params.port);
         params.tlsServerName = params.host;
         params.host = TUNNEL_HOST;
         params.ssh = undefined;
      }

      return params;
   }

   /** Driver configuration */
   async driverConfig (): Promise<sql.config> {
      const params = await this.getDbConfig();
      const { ssl } = params;
      // Microsoft Entra ID needs an encrypted connection (Azure SQL refuses the others)
      const encrypt = !!ssl || isEntraAuth(params.authType);
      const authentication = driverAuthentication(params);
      const config: sql.config = {
         server: params.host,
         port: params.port,
         user: params.user,
         password: params.password,
         database: params.database || 'master',
         connectionTimeout: 30000,
         // Queries of the editor can run for a long time: they are canceled by the user
         requestTimeout: 0,
         options: {
            appName: 'Antares SQL',
            // Dates are read as UTC: the values are the ones stored, independent from the local time zone
            useUTC: true,
            encrypt,
            // Without SSL options the certificate is trusted, except for Entra ID (Azure servers have valid certificates)
            trustServerCertificate: ssl ? !ssl.rejectUnauthorized : !isEntraAuth(params.authType),
            enableArithAbort: true,
            ...(params.tlsServerName ? { serverName: params.tlsServerName } : {})
         },
         ...(authentication ? { authentication } : {})
      };

      if (ssl?.ca || ssl?.cert || ssl?.key) {
         config.options.cryptoCredentialsDetails = {
            ca: ssl.ca || undefined,
            cert: ssl.cert || undefined,
            key: ssl.key || undefined,
            ciphers: ssl.ciphers || undefined
         };
      }

      return config;
   }

   async connect () {
      this._main = await this.createPool(this._poolSize || 1);
      this._refuseOpenTransactions(this._main);
   }

   /** A new pool with `size` connections (1 = a single session, e.g. for the exporter) */
   async createPool (size = 1) {
      const config = await this.driverConfig();
      const pool = new sql.ConnectionPool({
         ...config,
         pool: { min: 0, max: size, idleTimeoutMillis: size === 1 ? Number.MAX_SAFE_INTEGER : 30000 }
      });

      // Errors of idle connections would be unhandled errors of the main process
      pool.on('error', () => this._broken.add(pool));
      await pool.connect();
      return pool;
   }

   /** A new single-session pool (the exporter streams on its own connection: close it when done) */
   createConnection () {
      return this.createPool(1);
   }

   /**
    * Pool for a query run: the tab pool when autocommit is off, otherwise the main pool.
    * The request is created by the caller with `connection.request()` and registered with `track()`.
    */
   async acquire (args: antares.QueryParams = {}): Promise<ConnectionLease<SQLServerConnection>> {
      await this._tunnel?.ready();
      let connection: sql.ConnectionPool;

      if (this.scripts.usesTab(args)) {
         connection = this._tabConnections.get(args.tabUid);
         if (connection && (this._broken.has(connection) || !connection.connected)) {
            this.closeTab(args.tabUid);
            throw new LostConnectionError();
         }
         if (!connection) {
            connection = await this.createPool(1);
            this._keepSession(connection, args.tabUid);
            // As BEGIN TRANSACTION, but another one starts by itself after a COMMIT of the user
            if (!this.scripts.has(args.tabUid)) await connection.request().batch('SET IMPLICIT_TRANSACTIONS ON');
            this._tabConnections.set(args.tabUid, connection);
         }
      }
      else {
         if (!this._main || this._broken.has(this._main) || (!this._main.connected && !this._main.connecting)) {
            this._main?.close().catch((): null => null);
            this._main = await this.createPool(this._poolSize || 1);
            this._refuseOpenTransactions(this._main);
         }
         connection = this._main;
      }

      return createLease(connection, () => {
         if (args.tabUid) this._runningRequests.delete(args.tabUid);
      });
   }

   /**
    * The pool of a tab replaces a lost session with a new one, without a word: its transaction is gone, and what comes next
    * would be saved at once. That session is refused
    */
   private _keepSession (pool: sql.ConnectionPool, tabUid: string) {
      const internals = pool as unknown as { _poolCreate: () => Promise<unknown> };
      const create = internals._poolCreate.bind(pool);
      let isCreated = false;
      internals._poolCreate = async () => {
         if (isCreated) {
            // The next query of the tab starts from a new session
            if (this._tabConnections.get(tabUid) === pool) {
               this._tabConnections.delete(tabUid);
               this.scripts.delete(tabUid);
            }
            // Closed at once, the pool would answer with an error of its own
            setImmediate(() => pool.close().catch((): null => null));
            throw new LostConnectionError();
         }
         const session = await create();
         isCreated = true;
         return session;
      };
   }

   /** Remembers the request running in a tab, to cancel it */
   track (tabUid: string | undefined, request: sql.Request) {
      if (tabUid) this._runningRequests.set(tabUid, request);
   }

   /** Cancels the request running in a tab (true if there was one) */
   cancel (tabUid: string) {
      const request = this._runningRequests.get(tabUid);
      if (!request) return false;
      request.cancel();
      return true;
   }

   /** Commits and closes the tab connection: the next query of the tab starts a new transaction */
   async commitTab (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         // A BEGIN of the user is nested in the transaction of the tab: one COMMIT would not save anything
         await connection.request().batch('WHILE @@TRANCOUNT > 0 COMMIT TRANSACTION');
         this.closeTab(tabUid);
      }
   }

   async rollbackTab (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         await connection.request().batch('IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION');
         this.closeTab(tabUid);
      }
   }

   async isInTransaction (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (!connection?.connected || this._broken.has(connection)) return false;
      const { recordset } = await connection.request().batch<{ n: number }>('SELECT @@TRANCOUNT AS n');
      return recordset[0].n > 0;
   }

   /** Whether the script of a tab leaves something to end: a transaction, or the mode where every statement starts one */
   async isScriptOpen (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (!connection?.connected || this._broken.has(connection)) return false;
      const { recordset } = await connection.request().batch<{ n: number }>('SELECT @@TRANCOUNT + (@@OPTIONS & 2) AS n');
      return recordset[0].n > 0;
   }

   /**
    * A procedure can leave its transaction open (error 266): the connection can't go back to the pool with it, or the
    * changes of the other tabs would end there. Closed, the server undoes it
    */
   private _refuseOpenTransactions (pool: sql.ConnectionPool) {
      const internals = pool as unknown as { release: (connection: { inTransaction: boolean; close: () => void }) => unknown };
      const release = internals.release.bind(pool);
      internals.release = connection => {
         if (connection.inTransaction) connection.close();
         return release(connection);
      };
   }

   closeTab (tabUid: string) {
      this.scripts.delete(tabUid);
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         connection.close().catch((): null => null);
         this._tabConnections.delete(tabUid);
      }
   }

   destroy () {
      for (const tabUid of [...this._tabConnections.keys()])
         this.closeTab(tabUid);

      this._main?.close().catch((): null => null);
      this._main = undefined;
      this._tunnel?.close();
   }
}
