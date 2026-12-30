import { ClientCode, QueryParams } from 'common/interfaces/antares';
import { removeComments } from 'common/libs/sqlUtils';

const STARTS = /^\s*(?:BEGIN|START\s+TRANSACTION|SAVEPOINT)\b|^\s*SET\s+(?:SESSION\s+|@@(?:SESSION\.)?)?autocommit\s*=\s*(?:0|OFF)\b/i;

/** Whether a script starts a transaction by itself */
export const startsTransaction = (statements: string[], client: ClientCode) =>
   statements.some(statement => {
      const sql = removeComments(statement, client);
      return client === 'mssql' ? /\bBEGIN\s+TRAN/i.test(sql) : STARTS.test(sql);
   });

/** Whether a statement ends the transaction of a tab with manual commit: the next one needs another */
export const endsTransaction = (statement: string, client: ClientCode) =>
   /^\s*(?:COMMIT|ROLLBACK(?!\s+(?:(?:WORK|TRANSACTION)\s+)?TO\b)|END|ABORT)\b/i.test(removeComments(statement, client));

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
    * fails: nobody could tell which part of it was done
    */
   async run<T> (tabUid: string, starts: boolean, script: () => Promise<T>, { isOpen, close }: { isOpen: () => boolean | Promise<boolean>; close: () => unknown }): Promise<T> {
      const isNew = starts && !this._tabs.has(tabUid);
      if (isNew) this._tabs.add(tabUid);
      if (!tabUid || !this._tabs.has(tabUid)) return script();

      let failed = true;
      try {
         const result = await script();
         failed = false;
         return result;
      }
      finally {
         // A connection that doesn't answer anymore has no transaction
         if ((failed && isNew) || !await Promise.resolve().then(isOpen).catch(() => false)) {
            await close();
            this._tabs.delete(tabUid);
         }
      }
   }
}
