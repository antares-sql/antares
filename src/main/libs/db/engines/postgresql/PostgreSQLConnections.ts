import SSHConfig from '@fabio286/ssh2-promise/lib/sshConfig';
import * as antares from 'common/interfaces/antares';
import { connectionStringValues, isConnectionString } from 'common/libs/connectionString';
import { isSocketHost } from 'common/libs/socketHost';
import { isIP } from 'net';
import * as pg from 'pg';
import { parse } from 'pg-connection-string';
import { ConnectionOptions } from 'tls';

import { certificateError, LostConnectionError, readableError, TCP_KEEPALIVE_DELAY_MS } from '../../core/connectionHealth';
import { ConnectionLease, createLease, NestedLeases } from '../../core/ConnectionLease';
import { RunningQueries } from '../../core/RunningQueries';
import { ScriptTransactions, startsTransaction } from '../../core/scriptTransactions';
import { SOCKET_WITH_SSH } from '../../core/socketParams';
import { SshTunnel, TUNNEL_HOST } from '../../core/SshTunnel';
import { IsolatedPgClient } from './IsolatedPgClient';

export type PostgreSQLParams = pg.ClientConfig & {
   schema: string;
   ssl?: ConnectionOptions;
   ssh?: SSHConfig;
   readonly: boolean;
   isDatabaseSwitched?: boolean;
};

export type PostgreSQLConnection = pg.Client | pg.PoolClient;

type SslOptions = ConnectionOptions & { isAnyNameAccepted?: boolean };

/** The option of the app to not check the host name, that this driver doesn't have */
function sslOptions ({ verifyIdentity, ...ssl }: ConnectionOptions & { verifyIdentity?: boolean }): SslOptions {
   return verifyIdentity === false ? { ...ssl, isAnyNameAccepted: true } : ssl;
}

/** The configuration goes to the workers too, that can't receive functions: the one of the string accepts any name in the certificate */
function withoutFunctions (ssl: unknown): unknown {
   if (!ssl || typeof ssl !== 'object') return ssl;
   const { checkServerIdentity, ...options } = ssl as SslOptions;
   return checkServerIdentity ? { ...options, isAnyNameAccepted: true } : options;
}

const withFunctions = <T extends { ssl: SslOptions }>(config: T): T => config.ssl?.isAnyNameAccepted
   ? { ...config, ssl: { ...config.ssl, checkServerIdentity: (): undefined => undefined } }
   : config;

/**
 * Connections of a PostgreSQL client: main pool (or single client), the dedicated
 * clients of query tabs with autocommit off, the SSH tunnel and the pool keepalive.
 */
export class PostgreSQLConnections {
   private readonly _params: PostgreSQLParams;
   private readonly _poolSize?: number;
   private readonly _nested: NestedLeases;
   private readonly _keepaliveMs: number;
   private _main?: pg.Pool | pg.Client;
   private _tunnel?: SshTunnel;
   /** What the certificate of the server is checked with */
   private _certificateHost: string;
   private _keepaliveTimer?: NodeJS.Timeout;
   /** Dedicated clients of query tabs with autocommit off */
   private readonly _tabConnections = new Map<string, pg.Client>();
   private readonly _running = new RunningQueries();
   /** Transactions started by the scripts of the tabs with autocommit */
   readonly scripts = new ScriptTransactions();
   /** Standalone clients closed by the server or the network: replaced on the next acquire */
   private readonly _broken = new WeakSet<pg.Client>();

   constructor (params: PostgreSQLParams, poolSize?: number, keepaliveMs = 10 * 60 * 1000) {
      this._params = params;
      this._poolSize = poolSize;
      this._nested = new NestedLeases(poolSize ?? 0);
      this._keepaliveMs = keepaliveMs;
   }

   get isPool () {
      return !!this._poolSize;
   }

   async getDbConfig () {
      this._params.application_name = 'Antares SQL';

      const dbConfig = {
         host: this._params.host,
         port: this._params.port,
         user: this._params.user,
         connectionString: this._params.connectionString,
         database: 'postgres' as string,
         password: this._params.password,
         ssl: null as ConnectionOptions,
         keepAlive: true,
         keepAliveInitialDelayMillis: TCP_KEEPALIVE_DELAY_MS
      };

      if (this._params.database?.length) dbConfig.database = this._params.database;

      if (this._params.ssl) dbConfig.ssl = sslOptions(this._params.ssl);

      // The name the certificate is checked with through a tunnel, that can't be an address
      let servername = 'localhost';

      // Never given to the driver: it would put the string before the tunnel and the database chosen later, and
      // the empty parts of it before the fields of the connection
      if (dbConfig.connectionString?.trim()) {
         const connectionString = dbConfig.connectionString.trim();
         if (!isConnectionString(connectionString)) throw new Error('The connection string is not valid: it must start with "postgres://"');
         const { ssl, ...options } = parse(connectionString);
         const values = connectionStringValues(connectionString);
         Object.assign(dbConfig, options, {
            host: this._params.host,
            port: this._params.port,
            user: this._params.user,
            password: this._params.password,
            ...values,
            database: (!this._params.isDatabaseSwitched && values.database) || dbConfig.database,
            ...(ssl === undefined ? {} : { ssl: withoutFunctions(ssl) })
         });
         if (values.host && !isIP(values.host)) servername = values.host;
      }
      dbConfig.connectionString = undefined;
      this._certificateHost = this._params.ssh ? servername : dbConfig.host;

      if (this._params.ssh) {
         if (isSocketHost(dbConfig.host)) throw new Error(SOCKET_WITH_SSH);
         this._tunnel ??= new SshTunnel(this._params.ssh);
         dbConfig.port = await this._tunnel.open(dbConfig.host || 'localhost', +dbConfig.port || 5432);
         dbConfig.host = TUNNEL_HOST;
         if (dbConfig.ssl) dbConfig.ssl = { ...dbConfig.ssl, servername };
      }

      return dbConfig;
   }

   async connect () {
      this._main = this.isPool ? await this.createPool() : await this.createConnection();
   }

   /** A new standalone client (the exporter streams on its own client) */
   async createConnection () {
      const dbConfig = await this.getDbConfig();
      const client = new IsolatedPgClient(withFunctions(dbConfig));
      // Errors of an idle client (server restart, network drop) would be unhandled errors of the
      // main process: mark the client, it is replaced on the next acquire
      client.on('error', () => this._broken.add(client));
      client.on('end', () => this._broken.add(client));
      await client.connect().catch(err => {
         throw certificateError(err, this._certificateHost);
      });
      await this._setUp(client);

      return client;
   }

   private async _setUp (client: pg.ClientBase) {
      // Before PostgreSQL 12 the server rounds the floats it sends to 15 digits, if not told otherwise.
      // A server that doesn't know the setting (only compatible with PostgreSQL) can be used anyway
      await client.query('SET extra_float_digits = 3').catch((): null => null);
      // The owner of a database can turn it off for who connects to it: a backslash in a name or in a value would
      // escape the quote after it, and the rest would run as SQL
      await client.query('SET standard_conforming_strings = on').catch((): null => null);

      if (this._params.readonly)
         await client.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
   }

   /** A new pool (the import worker uses its own) */
   async createPool () {
      const dbConfig = await this.getDbConfig();
      const pool = new pg.Pool({
         ...withFunctions(dbConfig),
         Client: IsolatedPgClient,
         max: this._poolSize,
         idleTimeoutMillis: 0,
         onConnect: client => this._setUp(client)
      });

      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = setInterval(() => this.keepAlive(), this._keepaliveMs);

      // An idle pooled client failed: the pool already discards it and opens a new one when needed
      pool.on('error', (): null => null);

      return pool;
   }

   /**
    * Connection for a query run: the tab client when autocommit is off,
    * otherwise a pooled client (or the single client).
    */
   acquire (args: antares.QueryParams = {}, statement?: string): Promise<ConnectionLease<PostgreSQLConnection>> {
      const isPooled = this.isPool && !this.scripts.usesTab(args);
      const borrow = () => this.borrow(args, statement).catch(err => {
         throw readableError(err);
      });
      return isPooled && (args.nest || args.details) ? this._nested.acquire(borrow) : borrow();
   }

   private async borrow (args: antares.QueryParams, statement?: string): Promise<ConnectionLease<PostgreSQLConnection>> {
      await this._tunnel?.ready();
      let connection: PostgreSQLConnection;
      let fromPool = false;

      if (this.scripts.usesTab(args)) {
         connection = this._tabConnections.get(args.tabUid);
         if (connection && this._broken.has(connection as pg.Client)) {
            this.closeTab(args.tabUid);
            throw new LostConnectionError();
         }
         if (!connection) {
            const tabConnection = await this.createConnection();
            this._tabConnections.set(args.tabUid, tabConnection);
            connection = tabConnection;
         }
         await this.begin(connection, args, statement);
      }
      else if (this.isPool) {
         connection = await (this._main as pg.Pool).connect().catch(err => {
            throw certificateError(err, this._certificateHost);
         });
         fromPool = true;
      }
      else {
         if (!this._main || this._broken.has(this._main as pg.Client)) {
            (this._main as pg.Client)?.end().catch((): null => null);
            this._main = await this.createConnection();
         }
         connection = this._main as pg.Client;
      }

      await this._running.settled(this.serverId(connection));
      const endRun = args.tabUid && this.isPool ? this._running.start(args.tabUid, this.serverId(connection)) : undefined;

      return createLease(connection, () => {
         if (fromPool) this.giveBack(connection as pg.PoolClient);
         endRun?.();
      });
   }

   /** With manual commit, a transaction for the next statement: also after the one that the user ended with a COMMIT */
   async begin (connection: PostgreSQLConnection, args: antares.QueryParams, statement = '') {
      if (args.autocommit || !args.tabUid || this.scripts.has(args.tabUid)) return;
      if (connection.getTransactionStatus() === 'I' && !startsTransaction([statement], 'pg')) await connection.query('START TRANSACTION');
   }

   /** A failed script with a transaction leaves it aborted: on that client any other query would fail */
   private giveBack (client: pg.PoolClient) {
      if (client.getTransactionStatus() === 'I') {
         client.release();
         return;
      }
      // The status after an error can arrive later than the error: a query tells it for sure
      client.query('SELECT 1').catch(() => client.query('ROLLBACK')).then(() => client.release(), err => client.release(err));
   }

   /** PID of the backend */
   private serverId (connection: PostgreSQLConnection): number {
      return (connection as pg.PoolClient & { processID: number }).processID;
   }

   /** Cancels the query running in a tab with the command given by `sql` */
   async cancelTab (tabUid: string, sql: (id: number) => string) {
      await this._running.cancel(tabUid, () => this.acquire({ autocommit: true }), (connection, id) => connection.query(sql(id)));
   }

   /** Commits and closes the tab client: the next query of the tab starts a new transaction */
   async commitTab (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         await this._running.settled(this.serverId(connection));
         await connection.query('COMMIT');
         this.closeTab(tabUid);
      }
   }

   async rollbackTab (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         await this._running.settled(this.serverId(connection));
         await connection.query('ROLLBACK');
         this.closeTab(tabUid);
      }
   }

   isInTransaction (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      return !!connection && !this._broken.has(connection) && connection.getTransactionStatus() !== 'I';
   }

   closeTab (tabUid: string) {
      this.scripts.delete(tabUid);
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         connection.end().catch((): null => null);
         this._tabConnections.delete(tabUid);
      }
   }

   private async keepAlive () {
      try {
         const connection = await (this._main as pg.Pool).connect();
         // After an error the pool closes the connection instead of keeping it
         await connection.query('SELECT 1+1').then(() => connection.release(), err => connection.release(err));
      }
      catch (_) {}
   }

   destroy () {
      for (const tabUid of [...this._tabConnections.keys()])
         this.closeTab(tabUid);

      this._main?.end().catch((): null => null);
      this._main = undefined;
      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = undefined;
      this._tunnel?.close();
   }
}
