export { uniqueColumnNames } from 'common/libs/uniqueColumnNames';

/**
 * Result rows are objects keyed by column name: two columns with the same name (`SELECT a.id, b.id`,
 * `SELECT 1, 2` on PostgreSQL) would share a key and one of the values would be lost (#634, #975).
 * Drivers are asked for array rows, and the columns get unique names here.
 */

/** Array rows to object rows with the given keys (in column order) */
export function arrayRowsToObjects (rows: unknown[][], keys: string[]): Record<string, unknown>[] {
   return rows.map(row => {
      const obj: Record<string, unknown> = {};
      keys.forEach((key, i) => {
         obj[key] = row[i];
      });
      return obj;
   });
}
