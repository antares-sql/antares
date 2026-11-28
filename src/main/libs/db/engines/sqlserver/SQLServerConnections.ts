import * as antares from 'common/interfaces/antares';
import sql = require('mssql');

import { LostConnectionError } from '../../core/connectionHealth';
import { ConnectionLease, createLease } from '../../core/ConnectionLease';
import { ClientConnectionParams } from '../../core/connectionParams';
import { SshTunnel } from '../../core/SshTunnel';

export type SQLServerParams = ClientConnectionParams;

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

   get isPool () {
      return !!this._poolSize;
   }

   /** Driver configuration (also passed to the export/import workers) */
   async getDbConfig (): Promise<sql.config> {
      const { ssl } = this._params;
      const config: sql.config = {
         server: this._params.host,
         port: this._params.port,
         user: this._params.user,
         password: this._params.password,
         database: this._params.database || 'master',
         connectionTimeout: 30000,
         // Queries of the editor can run for a long time: they are canceled by the user
         requestTimeout: 0,
         options: {
            appName: 'Antares SQL',
            // Dates are read as UTC: the values are the ones stored, independent from the local time zone
            useUTC: true,
            encrypt: !!ssl,
            trustServerCertificate: ssl ? !ssl.rejectUnauthorized : true,
            enableArithAbort: true
         }
      };

      if (ssl?.ca || ssl?.cert || ssl?.key) {
         config.options.cryptoCredentialsDetails = {
            ca: ssl.ca || undefined,
            cert: ssl.cert || undefined,
            key: ssl.key || undefined,
            ciphers: ssl.ciphers || undefined
         };
      }

      if (this._params.ssh) {
         this._tunnel ??= new SshTunnel(this._params.ssh);
         config.server = '127.0.0.1';
         config.port = await this._tunnel.open(this._params.host, this._params.port);
      }

      return config;
   }

   async connect () {
      this._main = await this.createPool(this._poolSize || 1);
   }

   /** A new pool with `size` connections (1 = a single session, e.g. for the exporter) */
   async createPool (size = 1) {
      const config = await this.getDbConfig();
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
      let connection: sql.ConnectionPool;

      if (!args.autocommit && args.tabUid) {
         connection = this._tabConnections.get(args.tabUid);
         if (connection && (this._broken.has(connection) || !connection.connected)) {
            this.closeTab(args.tabUid);
            throw new LostConnectionError();
         }
         if (!connection) {
            connection = await this.createPool(1);
            await connection.request().batch('BEGIN TRANSACTION');
            this._tabConnections.set(args.tabUid, connection);
         }
      }
      else {
         if (!this._main || this._broken.has(this._main) || (!this._main.connected && !this._main.connecting)) {
            this._main?.close().catch((): null => null);
            this._main = await this.createPool(this._poolSize || 1);
         }
         connection = this._main;
      }

      return createLease(connection, () => {
         if (args.tabUid) this._runningRequests.delete(args.tabUid);
      });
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
         await connection.request().batch('IF @@TRANCOUNT > 0 COMMIT TRANSACTION');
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

   closeTab (tabUid: string) {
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
