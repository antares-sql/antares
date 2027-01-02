import SSHConfig from '@fabio286/ssh2-promise/lib/sshConfig';
import * as antares from 'common/interfaces/antares';
import * as mysql from 'mysql2/promise';
import { isIP } from 'net';

import { certificateError, LostConnectionError, readableError, TCP_KEEPALIVE_DELAY_MS } from '../../core/connectionHealth';
import { ConnectionLease, createLease, NestedLeases } from '../../core/ConnectionLease';
import { RunningQueries } from '../../core/RunningQueries';
import { ScriptTransactions } from '../../core/scriptTransactions';
import { SshTunnel, TUNNEL_HOST } from '../../core/SshTunnel';

export type MySQLParams = mysql.ConnectionOptions & {
   schema: string;
   ssl?: mysql.SslOptions;
   ssh?: SSHConfig;
   readonly: boolean;
   /** Loads table sizes in the structure (information_schema.TABLES, slower than SHOW FULL TABLES) */
   showTableSize?: boolean;
};

export type MySQLConnection = mysql.Pool | mysql.PoolConnection | mysql.Connection;

/**
 * Connections of a MySQL/MariaDB client: main pool (or single connection), the dedicated
 * connections of query tabs with autocommit off, the SSH tunnel and the pool keepalive.
 */
export class MySQLConnections {
   private readonly _params: MySQLParams;
   private readonly _poolSize?: number;
   private readonly _nested: NestedLeases;
   private readonly _keepaliveMs: number;
   private _main?: mysql.Pool | mysql.Connection;
   private _tunnel?: SshTunnel;
   private _keepaliveTimer?: NodeJS.Timeout;
   /** SQL run on every new session (read only mode, modes that change how the texts are read) */
   private _sessionSetup: string[] = [];
   /** Dedicated connections of query tabs with autocommit off */
   private readonly _tabConnections = new Map<string, mysql.Connection>();
   private readonly _running = new RunningQueries();
   /** Transactions started by the scripts of the tabs with autocommit */
   readonly scripts = new ScriptTransactions();
   /** Standalone connections closed by the server or the network: replaced on the next acquire */
   private readonly _broken = new WeakSet<mysql.Connection>();

   constructor (params: MySQLParams, poolSize?: number, keepaliveMs = 10 * 60 * 1000) {
      this._params = params;
      this._poolSize = poolSize;
      this._nested = new NestedLeases(poolSize ?? 0);
      this._keepaliveMs = keepaliveMs;
   }

   get isPool () {
      return !!this._poolSize;
   }

   async getDbConfig (): Promise<mysql.ConnectionOptions> {
      const dbConfig: mysql.ConnectionOptions = {
         host: this._params.host,
         port: this._params.port,
         user: this._params.user,
         password: this._params.password,
         database: undefined as string | undefined,
         ssl: null as mysql.SslOptions,
         supportBigNumbers: true,
         bigNumberStrings: true,
         enableKeepAlive: true,
         keepAliveInitialDelay: TCP_KEEPALIVE_DELAY_MS
      };

      if (this._params.schema?.length) dbConfig.database = this._params.schema;

      if (this._params.socketPath) {
         dbConfig.socketPath = this._params.socketPath;
         dbConfig.host = undefined;
      }

      if (this._params.ssl) dbConfig.ssl = this._params.ssl;

      if (this._params.ssh) {
         this._tunnel ??= new SshTunnel(this._params.ssh);
         dbConfig.host = TUNNEL_HOST;
         dbConfig.port = await this._tunnel.open(this._params.host, this._params.port);
      }

      // Without it the driver accepts a trusted certificate of any other host, and sends it the password.
      // It can't compare an address, nor the host at the end of a tunnel
      const ssl = this._params.ssl as mysql.SslOptions | undefined;
      if (ssl && ssl.rejectUnauthorized !== false && ssl.verifyIdentity !== false && dbConfig.host && !isIP(dbConfig.host))
         dbConfig.ssl = { ...ssl, verifyIdentity: true };

      return dbConfig;
   }

   async connect () {
      this._main = this.isPool ? await this.createPool() : await this.createConnection();

      // ANSI_QUOTES would turn "strings" into identifiers. With NO_BACKSLASH_ESCAPES the quotes that the app writes as \'
      // would end a text, and the rest of a value would run as SQL
      const [response] = await this._main.query<mysql.RowDataPacket[]>('SELECT @@SESSION.sql_mode AS mode').catch(err => {
         throw certificateError(err, this._params.host);
      });
      const sqlMode: string[] = response[0]?.mode?.split(',') ?? [];
      const safeMode = sqlMode.filter(mode => !['ANSI', 'ANSI_QUOTES', 'NO_BACKSLASH_ESCAPES'].includes(mode));

      this._sessionSetup = [];
      if (safeMode.length !== sqlMode.length)
         this._sessionSetup.push(`SET SESSION sql_mode = '${safeMode.join(',')}'`);
      if (this._params.readonly)
         this._sessionSetup.push('SET SESSION TRANSACTION READ ONLY');

      for (const sql of this._sessionSetup)
         await this._main.query(sql);

      if (this.isPool) {
         (this._main as mysql.Pool).on('connection', conn => {
            for (const sql of this._sessionSetup)
               conn.query(sql);
         });
      }
   }

   /** A new standalone connection */
   async createConnection () {
      const dbConfig = await this.getDbConfig();
      const connection = await mysql.createConnection({ ...dbConfig, dateStrings: true }).catch(err => {
         throw certificateError(err, this._params.host);
      });
      // Fatal errors of an idle connection (server restart, network drop) would be unhandled errors
      // of the main process: mark the connection, it is replaced on the next acquire
      connection.on('error', () => this._broken.add(connection));
      connection.on('end', () => this._broken.add(connection));
      return connection;
   }

   private isBroken (connection: mysql.Connection) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const inner = (connection as any).connection;
      return this._broken.has(connection) || !!inner?._closing || !!inner?._fatalError;
   }

   /** A new pool (the import worker uses its own) */
   async createPool () {
      const dbConfig = await this.getDbConfig();
      const pool = mysql.createPool({
         ...dbConfig,
         connectionLimit: this._poolSize,
         enableKeepAlive: true,
         dateStrings: true
      });

      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = setInterval(() => this.keepAlive(), this._keepaliveMs);

      return pool;
   }

   /**
    * Connection for a query run: the tab connection when autocommit is off,
    * otherwise a pooled connection (or the single connection).
    */
   acquire (args: antares.QueryParams = {}): Promise<ConnectionLease<MySQLConnection>> {
      const isPooled = this.isPool && !this.scripts.usesTab(args);
      return isPooled && (args.nest || args.details) ? this._nested.acquire(() => this.borrow(args)) : this.borrow(args);
   }

   private async borrow (args: antares.QueryParams, retry = false): Promise<ConnectionLease<MySQLConnection>> {
      try {
         await this._tunnel?.ready();
         let connection: MySQLConnection;
         let fromPool = false;

         if (this.scripts.usesTab(args)) {
            connection = this._tabConnections.get(args.tabUid);
            if (connection && this.isBroken(connection as mysql.Connection)) {
               this.closeTab(args.tabUid);
               throw new LostConnectionError();
            }
            if (!connection) {
               const tabConnection = await this.createConnection();
               for (const sql of this._sessionSetup)
                  await tabConnection.query(sql);
               if (!this.scripts.has(args.tabUid)) await tabConnection.query('SET SESSION autocommit=0');
               this._tabConnections.set(args.tabUid, tabConnection);
               connection = tabConnection;
            }
         }
         else if (this.isPool) {
            connection = await (this._main as mysql.Pool).getConnection();
            fromPool = true;
         }
         else {
            if (!this._main) await this.connect(); // Kept by a tab with its transaction: the tunnel is still in use
            else if (this.isBroken(this._main as mysql.Connection)) await this.reconnect();
            connection = this._main;
         }

         await this._running.settled(this.serverId(connection));
         const endRun = args.tabUid && this.isPool ? this._running.start(args.tabUid, this.serverId(connection)) : undefined;

         const lease = createLease(connection, () => {
            if (fromPool) (connection as mysql.PoolConnection).release();
            endRun?.();
         }, fromPool);

         try {
            if (args.schema)
               await connection.query(`USE \`${args.schema.replaceAll('`', '``')}\``);
         }
         catch (err) {
            lease.release();
            throw err;
         }

         return lease;
      }
      catch (error) {
         if (error instanceof LostConnectionError)
            throw error;
         else if (error.code === 'ECONNRESET' && !retry) {
            await this.reconnect();
            return this.borrow(args, true);
         }
         else
            throw new Error((readableError(error) as Error).message);
      }
   }

   private serverId (connection: MySQLConnection): number {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (connection as any).connection.connectionId;
   }

   /** Cancels the query running in a tab with the command given by `sql` */
   async cancelTab (tabUid: string, sql: (id: number) => string) {
      await this._running.cancel(tabUid, () => this.acquire({ autocommit: true }), (connection, id) => connection.query(sql(id)));
   }

   async commitTab (tabUid: string) {
      await this.endTransaction(tabUid, 'COMMIT');
   }

   async rollbackTab (tabUid: string) {
      await this.endTransaction(tabUid, 'ROLLBACK');
   }

   private async endTransaction (tabUid: string, sql: string) {
      const connection = this._tabConnections.get(tabUid);
      if (!connection) return;
      await this._running.settled(this.serverId(connection));
      await connection.query(sql);
      if (this.scripts.has(tabUid)) this.closeTab(tabUid); // It has autocommit on
   }

   /** Whether the connection of the tab is in a transaction: the flag of the server in its answer to a statement without rows */
   async isInTransaction (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (!connection || this.isBroken(connection)) return false;
      const [{ serverStatus }] = await connection.query<mysql.ResultSetHeader & { serverStatus: number }>('DO 0');
      return !!(serverStatus & 1);
   }

   /** Whether the script of a tab leaves something to end: a transaction, or autocommit off, where every statement starts one */
   async isScriptOpen (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      return !!connection && !this.isBroken(connection) && this.isOpen(connection);
   }

   private async isOpen (connection: MySQLConnection) {
      const [{ serverStatus }] = await connection.query<mysql.ResultSetHeader & { serverStatus: number }>('DO 0');
      return !!(serverStatus & 1) || !(serverStatus & 2);
   }

   /**
    * A shared connection left with a transaction open (by a procedure, XA...) becomes the one of the tab: true if it did.
    * The pool replaces it, the single connection is opened again
    */
   async keepTransaction (tabUid: string, lease: ConnectionLease<MySQLConnection>) {
      const connection = lease.connection as mysql.Connection;
      if (this.isBroken(connection) || !await this.isOpen(connection).catch(() => false)) return false;

      if (lease.pooled) {
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         (connection as any).connection._removeFromPool();
         connection.on('error', () => this._broken.add(connection));
         connection.on('end', () => this._broken.add(connection));
      }
      else this._main = undefined;

      this._tabConnections.set(tabUid, connection);
      this.scripts.add(tabUid);
      return true;
   }

   closeTab (tabUid: string) {
      this.scripts.delete(tabUid);
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         connection.destroy();
         this._tabConnections.delete(tabUid);
      }
   }

   private async keepAlive () {
      try {
         const connection = await (this._main as mysql.Pool).getConnection();
         try {
            await connection.ping();
         }
         finally {
            connection.release();
         }
      }
      catch (_) {}
   }

   /** Recreates the main pool/connection (and the tunnel), leaving tab transactions alone */
   private async reconnect () {
      this.closeMain();
      this._tunnel?.close();
      await this.connect();
   }

   private closeMain () {
      if (this.isPool)
         (this._main as mysql.Pool)?.end().catch((): null => null);
      else // end() of a connection already closed by the server would reject
         (this._main as mysql.Connection)?.destroy();
      this._main = undefined;
      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = undefined;
   }

   destroy () {
      for (const tabUid of [...this._tabConnections.keys()])
         this.closeTab(tabUid);

      this.closeMain();
      this._tunnel?.close();
   }
}
