import { ClientCode, QueryParams } from 'common/interfaces/antares';
import { removeComments } from 'common/libs/sqlUtils';

const STARTS = /^\s*(?:BEGIN|START\s+TRANSACTION|SAVEPOINT)\b|^\s*SET\s+(?:SESSION\s+|@@(?:SESSION\.)?)?autocommit\s*=\s*(?:0|OFF)\b/i;

const MSSQL_STARTS = /\bBEGIN\s+(?:DISTRIBUTED\s+)?TRAN|\bSET\s+(?:[\w\s,]+,\s*)?(?:IMPLICIT_TRANSACTIONS|ANSI_DEFAULTS)\b[\w\s,]*\bON\b/i;

/** Whether a script starts a transaction by itself, or a mode in which its statements do */
export const startsTransaction = (statements: string[], client: ClientCode) =>
   statements.some(statement => {
      const sql = removeComments(statement, client);
      return client === 'mssql' ? MSSQL_STARTS.test(sql) : STARTS.test(sql);
   });

/** Whether a statement ends the transaction of a tab with manual commit: the next one needs another */
export const endsTransaction = (statement: string, client: ClientCode) =>
   /^\s*(?:COMMIT|ROLLBACK(?!\s+(?:(?:WORK|TRANSACTION)\s+)?TO\b)|END|ABORT)\b/i.test(removeComments(statement, client));

/** Adds to the error of a script that the transaction it had open was undone: the user would not know */
export const withRollbackNote = (err: unknown) => {
   const note = 'The transaction left open by the script was rolled back.';
   if (err instanceof Error && !err.message.includes(note)) err.message += `\n${note}`;
   return err;
};

/**
 * Transactions started by the scripts of the tabs with autocommit. The connections of the app are shared: one left there
 * would take in the changes of the other tabs, lost with it at the disconnection. Such a script has a connection of its
 * own, that stays the one of the tab as long as the transaction is open.
 */
export class ScriptTransactions {
   private readonly _tabs = new Set<string>();

   /** Whether the queries of a tab run on its own connection: always with autocommit off */
   usesTab ({ autocommit, tabUid }: QueryParams) {
      return !!tabUid && (!autocommit || this._tabs.has(tabUid));
   }

   has (tabUid: string) {
      return this._tabs.has(tabUid);
   }

   add (tabUid: string) {
      this._tabs.add(tabUid);
   }

   delete (tabUid: string) {
      this._tabs.delete(tabUid);
   }

   /**
    * Runs a script. Its connection is closed if no transaction is open at the end, or if the script that started it
    * fails: nobody could tell which part of it was done. The error says that it was undone
    */
   async run<T> (tabUid: string, starts: boolean, script: () => Promise<T>, { isOpen, close }: { isOpen: () => boolean | Promise<boolean>; close: () => unknown }): Promise<T> {
      const isNew = starts && !this._tabs.has(tabUid);
      if (isNew) this._tabs.add(tabUid);
      if (!tabUid || !this._tabs.has(tabUid)) return script();

      // A connection that doesn't answer anymore has no transaction
      const isStillOpen = () => Promise.resolve().then(isOpen).catch(() => false);
      let failed = true;
      try {
         const result = await script();
         failed = false;
         return result;
      }
      catch (err) {
         throw isNew && await isStillOpen() ? withRollbackNote(err) : err;
      }
      finally {
         if ((failed && isNew) || !await isStillOpen()) {
            await close();
            this._tabs.delete(tabUid);
         }
      }
   }
}
