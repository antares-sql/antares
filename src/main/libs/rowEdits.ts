import { RowChanges, TableRowsUpdateParams } from 'common/interfaces/tableApis';

import { DatabaseClient, tableHasTransactions } from './db/core/contracts';
import { formatValue, rowValueCondition, rowValueLiteral } from './db/core/formatValue';

type ReadFile = (path: string) => Buffer;
type UpdateTarget = Pick<TableRowsUpdateParams, 'schema' | 'table' | 'primary'>;

/** One UPDATE with all the changed cells of a row, found by its key or, without a single-column one, by all its original values */
export function rowUpdateQuery (client: DatabaseClient, { schema, table, primary }: UpdateTarget, row: RowChanges, readFile: ReadFile) {
   const { dialect } = client;
   // Also for a NULL in a unique key: it would find no row
   const byKey = primary && row.id !== null && row.id !== undefined;
   let reload = !byKey;
   const values: Record<string, string> = {};
   for (const { field, type, content } of row.cells) {
      const formatted = formatValue(dialect, type, content, { readFile });
      values[field] = `= ${formatted.sql}`;
      reload ||= formatted.reload;
   }

   const where = byKey
      ? { [primary]: `= ${rowValueLiteral(dialect, row.id)}` }
      : Object.fromEntries(Object.entries(row.orgRow)
         .filter(([key]) => key !== '_antares_id')
         .map(([key, value]) => [key, rowValueCondition(dialect, value)]));

   return { query: client.schema(schema).update(values).from(table).where(where).limit(1), reload };
}

/** The statements that `updateTableRows` would run. Files are not read: their path stands for their content */
export function previewRowUpdates (client: DatabaseClient, params: TableRowsUpdateParams): string[] {
   return params.rows.map(row => {
      const files: string[] = [];
      const marker = (index: number) => Buffer.from(`antares-file-${index}`);
      let sql = rowUpdateQuery(client, params, row, path => marker(files.push(path) - 1)).query.toSQL();
      files.forEach((path, index) => {
         sql = sql.replace(client.dialect.blobLiteral(marker(index)), () => `/* ${path.replaceAll('*/', '* /')} */`);
      });
      return `${sql.trim()};`;
   });
}

/**
 * Saves the changed cells of the grid in one transaction, on a connection of its own: all of them or none.
 * `reload`: what is stored can differ from what the grid shows
 */
export async function updateTableRows (client: DatabaseClient, params: TableRowsUpdateParams, { tabUid, readFile }: { tabUid: string; readFile: ReadFile }) {
   const updates = params.rows.map(row => rowUpdateQuery(client, params, row, readFile));

   let done = 0;
   try {
      for (const { query } of updates) {
         await query.run({ tabUid, autocommit: false, split: false });
         done++;
      }
      await client.commitTab(tabUid);
   }
   catch (err) {
      await client.rollbackTab(tabUid).catch((): null => null);
      if (done && !await tableHasTransactions(client, params).catch(() => true))
         throw new Error(`${err.message ?? err}. The table has no transactions: the rows saved before the error keep their changes`);
      throw err;
   }
   finally {
      await client.destroyConnectionToCommit(tabUid);
   }

   return { reload: updates.some(({ reload }) => reload) };
}
