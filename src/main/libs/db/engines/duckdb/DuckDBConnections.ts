import type { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api';
import * as antares from 'common/interfaces/antares';
import { isMemoryDatabase, MEMORY_DATABASE } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as path from 'path';

import { ConnectionLease, createLease } from '../../core/ConnectionLease';
import { DuckDBDialect } from './DuckDBDialect';

export interface DuckDBParams {
   databasePath: string;
   readonly: boolean;
   /** Which database in memory: clients with the same id share it */
   memoryId?: string;
}

interface SharedInstance {
   instance: Promise<DuckDBInstance>;
   readonly: boolean;
   users: number;
}

/**
 * Open databases, by file. A file can be opened once per process: the connections of Antares to the same file,
 * the exporter and the importer share one instance, which is closed (releasing the file) with the last of them.
 */
const instances = new Map<string, SharedInstance>();

const instanceKey = ({ databasePath, memoryId }: DuckDBParams) => {
   if (isMemoryDatabase(databasePath)) return `${MEMORY_DATABASE}${memoryId}`;

   const resolved = path.resolve(databasePath);
   return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

async function openInstance (params: DuckDBParams): Promise<DuckDBInstance> {
   const { databasePath, readonly } = params;
   const key = instanceKey(params);
   let shared = instances.get(key);

   if (shared && shared.readonly !== !!readonly) {
      const mode = shared.readonly ? 'read-only' : 'read-write';
      throw new Error(`"${path.basename(databasePath)}" is already open in ${mode} mode by another connection: disconnect it first`);
   }

   if (!shared) {
      if (!isMemoryDatabase(databasePath) && !fs.existsSync(databasePath)) // DuckDB would create an empty database
         throw new Error(`Cannot open database "${databasePath}": the file does not exist`);

      // Loaded on the first connection: the native library is over 60 MB
      const instance = import('@duckdb/node-api').then(duckdb =>
         // eslint-disable-next-line camelcase
         duckdb.DuckDBInstance.create(databasePath, { access_mode: readonly ? 'READ_ONLY' : 'READ_WRITE' })
      );
      shared = { instance, readonly: !!readonly, users: 0 };
      instances.set(key, shared);
   }

   shared.users++;
   try {
      return await shared.instance;
   }
   catch (err) {
      if (instances.get(key) === shared) instances.delete(key);
      throw err;
   }
}

async function releaseInstance (params: DuckDBParams) {
   const key = instanceKey(params);
   const shared = instances.get(key);
   if (!shared || --shared.users > 0) return;

   instances.delete(key);
   (await shared.instance).closeSync();
}

export async function createDatabaseFile (databasePath: string) {
   const duckdb = await import('@duckdb/node-api');
   (await duckdb.DuckDBInstance.create(databasePath)).closeSync();
}

/** A DuckDB connection runs one query at a time: the others wait for their turn */
class Session {
   /** Schema set by the app, to not override at every query the one the user sets with USE */
   schema?: string;
   readonly connection: DuckDBConnection;
   private _last: Promise<void> = Promise.resolve();

   constructor (connection: DuckDBConnection) {
      this.connection = connection;
   }

   async lease (): Promise<ConnectionLease<DuckDBConnection>> {
      const previous = this._last;
      let release: () => void;
      this._last = new Promise(resolve => {
         release = resolve;
      });
      await previous;
      return createLease(this.connection, release);
   }

   /** Stops the running query and closes the connection once it has ended */
   async close () {
      this.connection.interrupt();
      await this._last;
      this.connection.closeSync();
   }
}

/**
 * Connections of a DuckDB client: one for each query tab, so that a long query blocks only its tab, which keeps its own
 * temporary tables, settings and transaction, and the ones of the app queries (structure, table data). The latter are
 * reused when free: a query that reads the details of its fields runs others while it still has its connection.
 */
export class DuckDBConnections {
   private readonly _params: DuckDBParams;
   private readonly _dialect: DuckDBDialect;
   private _instance?: DuckDBInstance;
   /** Connections of the app queries: the free ones, and all of them */
   private _idle: Session[] = [];
   private readonly _pool = new Set<Session>();
   private readonly _tabs = new Map<string, Promise<Session>>();

   constructor (params: DuckDBParams, dialect: DuckDBDialect) {
      this._params = params;
      this._dialect = dialect;
   }

   async connect () {
      if (this._instance) return;
      this._instance = await openInstance(this._params);

      try {
         const lease = await this._acquireShared();
         const result = await lease.connection.runAndReadAll('SELECT current_database()');
         this._dialect.catalog = String(result.getRows()[0][0]);
         lease.release();
      }
      catch (err) {
         await this.destroy();
         throw err;
      }
   }

   /** A new connection, to close when done (exporter and importer) */
   async open (schema?: string): Promise<DuckDBConnection> {
      await this.connect();
      const connection = await this._instance.connect();
      if (schema) await connection.run(this._useSql(schema));
      return connection;
   }

   private _useSql (schema: string) {
      return `USE ${this._dialect.quoteIdentifier(this._dialect.catalog)}.${this._dialect.quoteIdentifier(schema)}`;
   }

   private _tab (tabUid: string): Promise<Session> {
      let tab = this._tabs.get(tabUid);
      if (!tab) {
         tab = this._instance.connect().then(connection => new Session(connection));
         this._tabs.set(tabUid, tab);
      }
      return tab;
   }

   /** A free connection of the app queries, or a new one */
   private async _acquireShared (schema?: string): Promise<ConnectionLease<DuckDBConnection>> {
      let session = this._idle.pop();
      if (!session) {
         session = new Session(await this._instance.connect());
         this._pool.add(session);
      }

      const lease = await session.lease();
      const shared = createLease(lease.connection, () => {
         lease.release();
         this._idle.push(session);
      });
      return this._useSchema(session, shared, schema);
   }

   private async _useSchema (session: Session, lease: ConnectionLease<DuckDBConnection>, schema?: string) {
      try {
         if (schema && schema !== session.schema) {
            await lease.connection.run(this._useSql(schema));
            session.schema = schema;
         }
         return lease;
      }
      catch (err) {
         lease.release();
         throw err;
      }
   }

   /** The connection of the tab, in a transaction when autocommit is off; without a tab, one of the app queries */
   async acquire (args: antares.QueryParams = {}): Promise<ConnectionLease<DuckDBConnection>> {
      if (!this._instance) throw new Error('The connection is closed');
      if (!args.tabUid) return this._acquireShared(args.schema);

      const session = await this._tab(args.tabUid);
      const lease = await this._useSchema(session, await session.lease(), args.schema);
      if (args.autocommit !== false) return lease;

      try {
         await this._begin(lease.connection);
         return lease;
      }
      catch (err) {
         lease.release();
         throw err;
      }
   }

   /** Starts a transaction unless there is one (the user can also start or end it with a statement) */
   private async _begin (connection: DuckDBConnection) {
      if (!await this._inTransaction(connection))
         await connection.run('BEGIN TRANSACTION');
   }

   /** A BEGIN inside a transaction would abort it: without one, each query has a transaction id of its own */
   private async _inTransaction (connection: DuckDBConnection): Promise<boolean> {
      const id = async () => (await connection.runAndReadAll('SELECT txid_current()')).getRows()[0][0];
      try {
         const first = await id();
         return first === await id();
      }
      catch (err) {
         if (/transaction is aborted/i.test(String(err))) return true;
         throw err;
      }
   }

   private async _endTransaction (tabUid: string, command: 'COMMIT' | 'ROLLBACK') {
      const tab = await this._tabs.get(tabUid);
      if (!tab) return;

      const lease = await tab.lease();
      try {
         await lease.connection.run(command);
      }
      catch (err) {
         if (!/no transaction is active/i.test(String(err))) throw err;
      }
      finally {
         lease.release();
      }
   }

   commitTab (tabUid: string) {
      return this._endTransaction(tabUid, 'COMMIT');
   }

   rollbackTab (tabUid: string) {
      return this._endTransaction(tabUid, 'ROLLBACK');
   }

   /** Closes the connection of the tab: an open transaction is rolled back */
   async closeTab (tabUid: string) {
      const tab = this._tabs.get(tabUid);
      this._tabs.delete(tabUid);
      await (await tab)?.close();
   }

   async interruptTab (tabUid: string) {
      (await this._tabs.get(tabUid))?.connection.interrupt();
   }

   async destroy () {
      if (!this._instance) return;
      this._instance = undefined;

      const pool = [...this._pool];
      this._pool.clear();
      this._idle = [];

      try {
         await Promise.all([...this._tabs.keys()].map(tabUid => this.closeTab(tabUid)));
         await Promise.all(pool.map(session => session.close()));
      }
      finally {
         await releaseInstance(this._params);
      }
   }
}
