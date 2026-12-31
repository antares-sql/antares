import type { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api';
import * as antares from 'common/interfaces/antares';
import { isMemoryDatabase, MEMORY_DATABASE } from 'common/libs/fileDatabases';
import * as fs from 'fs';
import * as path from 'path';

import { ConnectionLease, createLease } from '../../core/ConnectionLease';
import { ScriptTransactions, startsTransaction } from '../../core/scriptTransactions';
import { DuckDBDialect } from './DuckDBDialect';
import { skipSystemOpenSslConfig } from './openSslConfig';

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
   /** Database files attached to this one, by name */
   attached: Map<string, string>;
   /** End of the last read of the triggers: see `readTriggers()` */
   triggersRead: Promise<unknown>;
}

/**
 * Open databases, by file. A file can be opened once per process: the connections of Antares to the same file,
 * the exporter and the importer share one instance, which is closed (releasing the file) with the last of them.
 */
const instances = new Map<string, SharedInstance>();

/** Loaded on the first connection: the native library is over 60 MB */
export const loadDuckDB = () => {
   skipSystemOpenSslConfig();
   return import('@duckdb/node-api');
};

const fileKey = (file: string) => {
   const resolved = path.resolve(file);
   return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

const instanceKey = ({ databasePath, memoryId }: DuckDBParams) =>
   isMemoryDatabase(databasePath) ? `${MEMORY_DATABASE}${memoryId}` : fileKey(databasePath);

async function openInstance (params: DuckDBParams): Promise<DuckDBInstance> {
   const { databasePath, readonly } = params;
   const key = instanceKey(params);
   let shared = instances.get(key);

   if (shared && shared.readonly !== !!readonly) {
      const mode = shared.readonly ? 'read-only' : 'read-write';
      throw new Error(`"${path.basename(databasePath)}" is already open in ${mode} mode by another connection: disconnect it first`);
   }

   if (!shared) {
      if (!isMemoryDatabase(databasePath)) {
         if (!fs.existsSync(databasePath)) // DuckDB would create an empty database
            throw new Error(`Cannot open database "${databasePath}": the file does not exist`);
         if (!readonly && [...instances.values()].some(({ attached }) => [...attached.values()].includes(key)))
            throw new Error(`"${path.basename(databasePath)}" is attached to another connection: detach it first, or connect in read-only mode`);
      }

      const instance = loadDuckDB().then(duckdb =>
         // eslint-disable-next-line camelcase
         duckdb.DuckDBInstance.create(databasePath, { access_mode: readonly ? 'READ_ONLY' : 'READ_WRITE' })
      );
      shared = { instance, readonly: !!readonly, users: 0, attached: new Map(), triggersRead: Promise.resolve() };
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
   const duckdb = await loadDuckDB();
   (await duckdb.DuckDBInstance.create(databasePath)).closeSync();
}

/** A DuckDB connection runs one query at a time: the others wait for their turn */
class Session {
   /** Schema set by the app, to not override at every query the one the user sets with USE */
   schema?: string;
   /** A database was detached: it could be the current one of this connection */
   recheck = false;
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
   /** Transactions started by the scripts of the tabs with autocommit */
   readonly scripts = new ScriptTransactions();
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

   private _useSql (name: string) {
      const { catalog, schema } = this._dialect.schemaRef(name);
      return `USE ${this._dialect.quoteIdentifier(catalog)}.${this._dialect.quoteIdentifier(schema)}`;
   }

   /**
    * Runs a query on duckdb_triggers(), one at a time for all the connections to the same database. To write the text of
    * a trigger with VALUES, DuckDB changes for a moment its definition, that is shared: another query that reads the
    * triggers meanwhile, even only their names, gets a wrong text.
    */
   async readTriggers<T> (read: () => Promise<T>): Promise<T> {
      const shared = this._instance && instances.get(instanceKey(this._params));
      if (!shared) return read();

      const result = shared.triggersRead.then(read);
      shared.triggersRead = result.catch((): null => null);
      return result;
   }

   /** Refuses a file open for writing by another connection: only one can open it, unless they all only read */
   checkAttachable (file: string) {
      const key = fileKey(file);
      const shared = instances.get(key);
      if (key === instanceKey(this._params)) throw new Error('This is the connected database');
      if (shared && !shared.readonly)
         throw new Error(`"${path.basename(file)}" is already open in another connection: disconnect it first`);
   }

   fileAttached (name: string, file: string) {
      instances.get(instanceKey(this._params))?.attached.set(name, fileKey(file));
   }

   /**
    * After a DETACH, of the app or of the user. The connections that were using a detached database go back to the
    * connected one at their next query.
    */
   async detached (remaining: string[]) {
      const attached = instances.get(instanceKey(this._params))?.attached;
      for (const name of [...attached?.keys() ?? []])
         if (!remaining.includes(name)) attached.delete(name);

      for (const session of [...this._pool, ...await Promise.all(this._tabs.values())])
         session.recheck = true;
   }

   private async _recheck (session: Session) {
      session.recheck = false;
      try {
         await session.connection.run('SELECT current_database()');
      }
      catch (err) {
         if (!/does not exist/i.test(String(err))) return; // e.g. an aborted transaction: the query will tell
         session.schema = undefined;
         await session.connection.run(this._useSql('main'));
      }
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
      // Not left on an attached database: if it stopped answering, the queries on the connected one would fail too
      return this._useSchema(session, shared, schema ?? (session.schema && 'main'));
   }

   private async _useSchema (session: Session, lease: ConnectionLease<DuckDBConnection>, schema?: string) {
      try {
         if (session.recheck) await this._recheck(session);
         if (schema && schema !== session.schema) {
            await lease.connection.run(this._useSql(schema)).catch(err => {
               throw /No catalog \+ schema/i.test(String(err)) ? new Error(`Schema "${schema}" not found`) : err;
            });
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
   async acquire (args: antares.QueryParams = {}, statement?: string): Promise<ConnectionLease<DuckDBConnection>> {
      if (!this._instance) throw new Error('The connection is closed');
      if (!args.tabUid) return this._acquireShared(args.schema);

      const session = await this._tab(args.tabUid);
      const lease = await this._useSchema(session, await session.lease(), args.schema);
      if (args.autocommit !== false) return lease;

      try {
         await this.begin(lease.connection, statement);
         return lease;
      }
      catch (err) {
         lease.release();
         throw err;
      }
   }

   /** Starts a transaction unless there is one (the user can also start or end it with a statement) */
   async begin (connection: DuckDBConnection, statement = '') {
      if (!await this._inTransaction(connection) && !startsTransaction([statement], 'duckdb'))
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

   async isInTransaction (tabUid: string) {
      const tab = await this._tabs.get(tabUid);
      if (!tab) return false;
      const lease = await tab.lease();
      try {
         return await this._inTransaction(lease.connection);
      }
      finally {
         lease.release();
      }
   }

   private async _endTransaction (tabUid: string, command: 'COMMIT' | 'ROLLBACK') {
      this.scripts.delete(tabUid);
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
      this.scripts.delete(tabUid);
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
