import { DatabaseClient } from '../db/core/contracts';

/** Writes rows on the connection of a tab, in as few statements as the engine allows */
export async function insertRows<T> (client: DatabaseClient, tabUid: string, rows: T[], sqlOf: (rows: T[]) => string) {
   const statements = client.dialect.multiRowInsert
      ? [sqlOf(rows)]
      // One statement per row, grouped by the engine (EXECUTE BLOCK)
      : client.dialect.statementBlocks(rows.map(row => sqlOf([row])));
   for (const sql of statements)
      await client.raw(sql, { tabUid, autocommit: false, split: false });
}

/** Which row of a refused block the database refuses, inserted one at a time (to be undone): null if none alone */
export async function refusedRow<T> (rows: T[], insert: (rows: T[]) => Promise<unknown>): Promise<number | null> {
   for (const [i, row] of rows.entries()) {
      try {
         await insert([row]);
      }
      catch {
         return i;
      }
   }
   return null;
}
