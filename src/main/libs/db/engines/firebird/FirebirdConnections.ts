import * as antares from 'common/interfaces/antares';
import * as firebird from 'node-firebird';

import { ConnectionLease, createLease, NestedLeases } from '../../core/ConnectionLease';
import { readExactTimes } from './exactTimes';

readExactTimes();

/**
 * blobAsText: text BLOBs as strings.
 * numericMode 'safe': INT64/INT128 beyond 2^53 as exact strings instead of rounded numbers (they may be primary keys)
 */
const ATTACH_OPTIONS = { blobAsText: true, numericMode: 'safe' } as const;

export type FirebirdConnection = firebird.Database | firebird.Transaction;

interface TabTransaction {
   database: firebird.Database;
   transaction: firebird.Transaction;
}

const promisify = (fn: (cb: (err?: Error) => void) => void) =>
   new Promise<void>((resolve, reject) => fn(err => err ? reject(err) : resolve()));

const SESSION_BINDS = [
   'SET BIND OF DECFLOAT TO VARCHAR(64)',
   'SET BIND OF TIME WITH TIME ZONE TO VARCHAR(64)',
   'SET BIND OF TIMESTAMP WITH TIME ZONE TO VARCHAR(64)'
];

type TransactionCallback = (err: Error | undefined, transaction?: firebird.Transaction) => void;

/**
 * For the transactions of a single statement: some changes of the structure fail only at the commit, and the driver leaves
 * the transaction open. The table could not be changed anymore until the connection is closed.
 */
const undoingFailedCommit = (callback: TransactionCallback): TransactionCallback => (err, transaction) => {
   if (transaction) {
      const commit = transaction.commit.bind(transaction);
      transaction.commit = done => commit((error?: Error) => error ? transaction.rollback(() => done?.(error)) : done?.(error));
   }
   callback(err, transaction);
};

/** Server connections already set up (pooled attachments are reused) */
const sessionsReady = new WeakSet<object>();

/**
 * READ COMMITTED that reads the last committed version of a record. The node-firebird default (NO RECORD_VERSION)
 * waits for the transactions that changed it: on Firebird 3 a query tab with autocommit off and pending changes
 * blocked every other read of the table. Firebird 4+ ignores the flag (read consistency). Named "read uncommitted"
 * by node-firebird: Firebird has no dirty reads.
 */
export const READ_COMMITTED = firebird.ISOLATION_READ_UNCOMMITTED;

/**
 * Sets up an attachment once:
 * - queries run without an explicit transaction (Database.query) start one with READ_COMMITTED;
 * - node-firebird describes DECFLOAT result columns with a wrong BLR (error -804, SQLDA incorrect type):
 *   Firebird 4+ sends them as exact strings instead;
 * - node-firebird reads TIME/TIMESTAMP WITH TIME ZONE as instants, without their time zone: sent as text
 *   (e.g. '2024-01-01 10:00:00.1234 Europe/Rome'), which also writes them back unchanged.
 * Older servers have neither these types nor SET BIND.
 */
async function setupSession (db: firebird.Database) {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const connection = (db as any).connection;
   const key = connection ?? db;
   if (sessionsReady.has(key)) return;
   sessionsReady.add(key);

   if (typeof connection?.startTransaction === 'function') {
      const startTransaction = connection.startTransaction.bind(connection);
      connection.startTransaction = (options: unknown, callback?: unknown) => typeof options === 'function'
         ? startTransaction({ isolation: READ_COMMITTED }, undoingFailedCommit(options as TransactionCallback))
         : startTransaction(options, callback);
   }

   for (const sql of SESSION_BINDS) {
      await new Promise<void>(resolve => {
         db.query(sql, [], () => resolve()); // Errors (Firebird < 4) ignored
      });
   }
}

/**
 * Connections of a Firebird client: pool (or single attachment) and the dedicated
 * attachments + transactions of query tabs with autocommit off.
 */
export class FirebirdConnections {
   private readonly _params: firebird.Options;
   private readonly _poolSize?: number;
   private readonly _nested: NestedLeases;
   private _pool?: firebird.ConnectionPool;
   private _single?: firebird.Database;
   private readonly _tabTransactions = new Map<string, TabTransaction>();

   constructor (params: firebird.Options, poolSize?: number) {
      this._params = params;
      this._poolSize = poolSize;
      this._nested = new NestedLeases(poolSize ?? 0);
   }

   get isPool () {
      return !!this._poolSize;
   }

   async connect () {
      if (this.isPool)
         this._pool = this.createPool();
      else
         this._single = await this.attach();
   }

   /** A new attachment */
   async attach () {
      const db = await new Promise<firebird.Database>((resolve, reject) => {
         firebird.attach({ ...this._params, ...ATTACH_OPTIONS }, (err, db) => {
            if (err) reject(err);
            else resolve(db);
         });
      });
      await setupSession(db);
      return db;
   }

   createPool () {
      return firebird.pool(this._poolSize, { ...this._params, ...ATTACH_OPTIONS });
   }

   /**
    * Connection for a query run: the tab transaction when autocommit is off,
    * otherwise a pooled attachment (returned to the pool on release) or the single attachment.
    */
   acquire (args: antares.QueryParams = {}): Promise<ConnectionLease<FirebirdConnection>> {
      const isPooled = this.isPool && (args.autocommit || !args.tabUid);
      return isPooled && (args.nest || args.details) ? this._nested.acquire(() => this.borrow(args)) : this.borrow(args);
   }

   private async borrow (args: antares.QueryParams): Promise<ConnectionLease<FirebirdConnection>> {
      if (!args.autocommit && args.tabUid) {
         let tab = this._tabTransactions.get(args.tabUid);
         if (!tab) {
            const database = await this.attach();
            const transaction = await new Promise<firebird.Transaction>((resolve, reject) => {
               database.transaction(READ_COMMITTED, (err, transaction) => {
                  if (err) reject(err);
                  else resolve(transaction);
               });
            });
            tab = { database, transaction };
            this._tabTransactions.set(args.tabUid, tab);
         }
         return createLease(tab.transaction);
      }

      if (this.isPool) {
         const database = await new Promise<firebird.Database>((resolve, reject) => {
            this._pool.get((err, db) => {
               if (err) reject(err);
               else resolve(db);
            });
         });
         await setupSession(database);
         return createLease(database, () => database.detach()); // back to the pool
      }

      return createLease(this._single);
   }

   /** Commits and closes the tab transaction: the next query of the tab starts a new one */
   async commitTab (tabUid: string) {
      const tab = this._tabTransactions.get(tabUid);
      if (tab) {
         await promisify(cb => tab.transaction.commit(cb));
         this._closeTab(tabUid);
      }
   }

   async rollbackTab (tabUid: string) {
      const tab = this._tabTransactions.get(tabUid);
      if (tab) {
         await promisify(cb => tab.transaction.rollback(cb));
         this._closeTab(tabUid);
      }
   }

   isInTransaction (tabUid: string) {
      return this._tabTransactions.has(tabUid);
   }

   /** Discards the tab transaction (rolled back by the server when the attachment closes) */
   closeTab (tabUid: string) {
      const tab = this._tabTransactions.get(tabUid);
      if (tab) {
         this._tabTransactions.delete(tabUid);
         tab.transaction.rollback(() => tab.database.detach());
      }
   }

   private _closeTab (tabUid: string) {
      const tab = this._tabTransactions.get(tabUid);
      this._tabTransactions.delete(tabUid);
      tab?.database.detach();
   }

   destroy () {
      for (const [tabUid, tab] of [...this._tabTransactions]) {
         this._tabTransactions.delete(tabUid);
         tab.database.detach();
      }

      this._pool?.destroy();
      this._pool = undefined;
      this._single?.detach();
      this._single = undefined;
   }
}
