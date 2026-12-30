import * as antares from 'common/interfaces/antares';
import { removeComments } from 'common/libs/sqlUtils';
import * as fs from 'fs';

import sqlite = require('better-sqlite3');

import { ConnectionLease, createLease } from '../../core/ConnectionLease';
import { ScriptTransactions, startsTransaction } from '../../core/scriptTransactions';

export interface SQLiteParams {
   databasePath: string;
   readonly: boolean;
}

/** SQLite ignores it, without an error, inside a transaction */
const setsForeignKeys = (statement: string) => /^\s*PRAGMA\s+(?:\S+\s*\.\s*)?foreign_keys\b/i.test(removeComments(statement, 'sqlite'));

/** Databases attached to a handle, by Antares or by a statement: 0 is the main one, 1 the temporary one */
const attachedTo = (connection: sqlite.Database) =>
   (connection.pragma('database_list') as { seq: number; name: string; file: string }[]).filter(({ seq }) => seq > 1);

const isAttachedTo = (connection: sqlite.Database, name: string) =>
   attachedTo(connection).some(database => database.name.toLowerCase() === name.toLowerCase());

const attach = (connection: sqlite.Database, name: string, file: string) => connection.prepare('ATTACH ? AS ?').run(file, name);

/**
 * Connections of an SQLite client: the main database handle and the dedicated
 * handles of query tabs with autocommit off.
 */
export class SQLiteConnections {
   private readonly _params: SQLiteParams;
   private _main?: sqlite.Database;
   private readonly _tabConnections = new Map<string, sqlite.Database>();
   /** Transactions started by the scripts of the tabs with autocommit */
   readonly scripts = new ScriptTransactions();

   constructor (params: SQLiteParams) {
      this._params = params;
   }

   connect () {
      this._main = this.open();
   }

   /** A new handle on the database file, with the databases attached to the main one */
   open () {
      const connection = sqlite(this._params.databasePath, {
         fileMustExist: true,
         readonly: this._params.readonly
      });
      try {
         for (const { name, file } of this._main ? attachedTo(this._main) : [])
            if (file && fs.existsSync(file)) attach(connection, name, file); // SQLite would create a missing file
      }
      catch (err) {
         connection.close();
         throw err;
      }
      return connection;
   }

   /** Attaches a database, already attached to the main handle, to the ones of the tabs */
   attachToTabs (name: string, file: string) {
      for (const connection of this._tabConnections.values())
         if (!isAttachedTo(connection, name)) attach(connection, name, file);
   }

   /** Detaches a database from every handle, or from none: a tab that changed it in its transaction refuses */
   async detach (name: string, detachMain: () => Promise<unknown>) {
      const detached: { connection: sqlite.Database; file: string }[] = [];
      try {
         for (const connection of this._tabConnections.values()) {
            const database = attachedTo(connection).find(database => database.name === name);
            if (!database) continue;
            connection.prepare('DETACH ?').run(name);
            detached.push({ connection, file: database.file });
         }
         await detachMain();
      }
      catch (err) {
         for (const { connection, file } of detached) attach(connection, name, file);
         throw err;
      }
   }

   /** The tab handle when autocommit is off, otherwise the main handle */
   acquire (args: antares.QueryParams = {}, statement?: string): ConnectionLease<sqlite.Database> {
      if (this.scripts.usesTab(args)) {
         let connection = this._tabConnections.get(args.tabUid);
         if (!connection) {
            connection = this.open();
            this._tabConnections.set(args.tabUid, connection);
         }
         this.begin(connection, args, statement);
         return createLease(connection);
      }

      return createLease(this._main);
   }

   /** With manual commit, a transaction for the next statement: also after the one that the user ended with a COMMIT */
   begin (connection: sqlite.Database, args: antares.QueryParams, statement = '') {
      if (args.autocommit || !args.tabUid || this.scripts.has(args.tabUid)) return;
      if (connection.inTransaction || startsTransaction([statement], 'sqlite') || setsForeignKeys(statement)) return;
      connection.prepare('BEGIN TRANSACTION').run();
   }

   /**
    * To call after an error: the handle is also the one of the app, so a transaction that the script started can't stay
    * open, nor the settings that it would have given back at its end. Tells whether a transaction was undone
    */
   beforeScript (connection: sqlite.Database): () => boolean {
      if (connection.inTransaction) return () => false; // The user's one, or of the tab
      const settings = ['foreign_keys', 'legacy_alter_table'].map(name => [name, connection.pragma(name, { simple: true })]);
      return () => {
         const isUndone = connection.inTransaction;
         if (isUndone) connection.prepare('ROLLBACK').run();
         for (const [name, value] of settings) connection.pragma(`${name} = ${value}`);
         return isUndone;
      };
   }

   /** Commits and closes the tab handle: the next query of the tab starts a new transaction */
   commitTab (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         if (connection.inTransaction) connection.prepare('COMMIT').run();
         this.closeTab(tabUid);
      }
   }

   rollbackTab (tabUid: string) {
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         if (connection.inTransaction) connection.prepare('ROLLBACK').run();
         this.closeTab(tabUid);
      }
   }

   isInTransaction (tabUid: string) {
      return !!this._tabConnections.get(tabUid)?.inTransaction;
   }

   closeTab (tabUid: string) {
      this.scripts.delete(tabUid);
      const connection = this._tabConnections.get(tabUid);
      if (connection) {
         connection.close();
         this._tabConnections.delete(tabUid);
      }
   }

   destroy () {
      for (const tabUid of [...this._tabConnections.keys()])
         this.closeTab(tabUid);

      this._main?.close();
      this._main = undefined;
   }
}
