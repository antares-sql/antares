/**
 * Changes and deletions of the rows of a grid: the only place that finds a row of the window in its table.
 * A row is found by its key or by the values shown, that can be of only some columns: what is found is counted before
 * changing it, so that no other row is ever touched. A cell is saved only over the value that was shown.
 */
import { RowChanges, TableDeleteParams, TableRowsUpdateParams } from 'common/interfaces/tableApis';
import { binaryValue } from 'common/libs/binaryValue';
import { dateTimePattern, formatDateTime } from 'common/libs/dates';
import { pgArrayText } from 'common/libs/pgArrays';
import { isDeepStrictEqual } from 'util';

import { DatabaseClient, tableHasTransactions } from './db/core/contracts';
import { formatValue, rowConditions, rowValueLiteral } from './db/core/formatValue';

type Row = Record<string, unknown>;
type ReadFile = (path: string) => Buffer;
type Table = Pick<TableRowsUpdateParams, 'schema' | 'table' | 'primary'>;
type Where = Record<string, string>;
type Types = Record<string, string>;
type RunParams = { tabUid: string; autocommit: false; split: false };

/** Rows compared at most, when more than the expected ones have the same values */
const MAX_COMPARED = 1000;

/** A NULL in a unique key finds no row: those are found by all their values, as without a key */
const hasKey = ({ primary }: Table, row: Row) => !!primary && row[primary] !== null && row[primary] !== undefined;

const rowWhere = ({ dialect }: DatabaseClient, table: Table, row: Row, types: Types): Where => hasKey(table, row)
   ? { [table.primary]: `= ${rowValueLiteral(dialect, row[table.primary])}` }
   : rowConditions(dialect, table, row, types);

/** Types of the columns, needed only by the rows found by their values: some types have an = of their own */
async function columnTypes (client: DatabaseClient, table: Table, rows: Row[]): Promise<Types> {
   if (rows.every(row => hasKey(table, row))) return {};
   const columns = await client.getTableColumns({ schema: table.schema, table: table.table }) as { name: string; type: string }[];
   return Object.fromEntries(columns.map(({ name, type }) => [name, type?.toUpperCase()]));
}

/** Whether the rows found are the same in every column: then it doesn't matter which one changes */
async function areRowsEqual (client: DatabaseClient, { schema, table }: Table, where: Where, run: RunParams) {
   const columns = await client.getTableColumns({ schema, table }) as { name: string }[];
   const { rows } = await client
      .select(...columns.map(({ name }) => client.dialect.quoteIdentifier(name)))
      .schema(schema).from(table).where(where).limit(MAX_COMPARED + 1).run<Row>(run);
   return rows.length <= MAX_COMPARED && rows.every(row => isDeepStrictEqual(row, rows[0]));
}

/**
 * Throws unless the conditions find only the rows to change: at least `min`, at most `max`.
 * With `isLimited` the statement changes one row at a time, any of the equal ones
 */
async function checkFound (client: DatabaseClient, table: Table, where: Where, { min, max, isLimited }: { min: number; max: number; isLimited: boolean }, run: RunParams) {
   const { rows: [counted] } = await client.select('COUNT(*) AS matching_rows').schema(table.schema).from(table.table).where(where).run<Row>(run);
   const found = Number(Object.values(counted)[0]);

   if (found < min)
      throw new Error('Nothing was changed: a row is not in the table anymore with the values shown. Read the rows again');
   if (found > max && !(isLimited && client.dialect.limitsChanges && await areRowsEqual(client, table, where, run))) {
      throw new Error(`Nothing was changed: ${found} rows of the table have the values of the chosen ones (${max}). ` +
         'Show more columns of the table to tell them apart, or change them with a query');
   }
}

/** The same value, also typed in the grid: 5 and '5'. Texts must be equal in every character, not as the collation compares them */
function isSameValue (stored: unknown, value: unknown) {
   const [a, b] = [stored, value].map(value => binaryValue(value) ?? value ?? null);
   if (a === null || b === null) return a === b;
   if (Array.isArray(a) && typeof b === 'string') return pgArrayText(a) === b;
   return typeof a === 'object' || typeof b === 'object' ? JSON.stringify(a) === JSON.stringify(b) : String(a) === String(b);
}

/** The values of some columns of a row with a key, read as the grid reads them */
async function storedValues (client: DatabaseClient, { schema, table }: Table, where: Where, columns: string[], run: Partial<RunParams>): Promise<Row> {
   const { rows: [row], fields } = await client
      .select(...columns.map(name => client.dialect.quoteIdentifier(name)))
      .schema(schema).from(table).where(where).run<Row>({ ...run, details: true });
   // By position: an engine can change the case of the names
   return Object.fromEntries(Object.values(row ?? {}).map((value, i) => [columns[i], value instanceof Date
      ? formatDateTime(value, dateTimePattern(fields?.[i]?.datePrecision))
      : value]));
}

/** Throws if someone else changed the cells after they were read. Rows without a key are already found by all their values */
async function checkUnchanged (client: DatabaseClient, table: Table, { orgRow, cells }: RowChanges, where: Where, run: RunParams) {
   if (!hasKey(table, orgRow)) return;
   const stored = await storedValues(client, table, where, cells.map(({ field }) => field), run);
   const changed = cells.find(({ field, content }) => field in orgRow && !isSameValue(stored[field], orgRow[field]) && !isSameValue(stored[field], content));
   if (changed)
      throw new Error(`Nothing was changed: the value of "${changed.field}" in the table is not the one shown anymore, something else changed it. Read the rows again`);
}

/**
 * Whether the saved cells have another value in the table than in the grid, as 2 for 1.5 in an INT, or what a trigger wrote:
 * the rows must be read again, or the next change of the cell would be refused
 */
async function isStoredOtherwise (client: DatabaseClient, table: Table, { orgRow, cells }: RowChanges) {
   const key = cells.find(({ field }) => field === table.primary);
   const where = { [table.primary]: `= ${rowValueLiteral(client.dialect, key ? key.content : orgRow[table.primary])}` };
   const stored = await storedValues(client, table, where, cells.map(({ field }) => field), {});
   return cells.some(({ field, content }) => !isSameValue(stored[field], content));
}

/** Runs the changes in one transaction, on a connection of its own: all of them or none */
async function inTransaction (client: DatabaseClient, table: Table, tabUid: string, change: (run: RunParams, onChanged: () => void) => Promise<void>) {
   let isChanged = false;
   try {
      await change({ tabUid, autocommit: false, split: false }, () => {
         isChanged = true;
      });
      await client.commitTab(tabUid);
   }
   catch (err) {
      await client.rollbackTab(tabUid).catch((): null => null);
      if (isChanged && !await tableHasTransactions(client, table).catch(() => true))
         throw new Error(`${err.message ?? err}. The table has no transactions: the rows changed before the error stay changed`);
      throw err;
   }
   finally {
      await client.destroyConnectionToCommit(tabUid);
   }
}

/** One UPDATE with all the changed cells of a row */
function rowUpdate (client: DatabaseClient, table: Table, { orgRow, cells }: RowChanges, types: Types, readFile: ReadFile) {
   let reload = !hasKey(table, orgRow);
   const values: Record<string, string> = {};
   for (const { field, type, content } of cells) {
      const formatted = formatValue(client.dialect, type, content, { readFile });
      values[field] = `= ${formatted.sql}`;
      reload ||= formatted.reload;
   }

   const where = rowWhere(client, table, orgRow, types);
   return { row: { orgRow, cells }, where, query: client.schema(table.schema).update(values).from(table.table).where(where).limit(1), reload };
}

/** The statements that `updateRows` would run. Files are not read: their path stands for their content */
export async function previewRowUpdates (client: DatabaseClient, params: TableRowsUpdateParams): Promise<string[]> {
   const types = await columnTypes(client, params, params.rows.map(({ orgRow }) => orgRow));
   return params.rows.map(row => {
      const files: string[] = [];
      const marker = (index: number) => Buffer.from(`antares-file-${index}`);
      let sql = rowUpdate(client, params, row, types, path => marker(files.push(path) - 1)).query.toSQL();
      files.forEach((path, index) => {
         sql = sql.replace(client.dialect.literals.blob(marker(index), true), () => `/* ${path.replaceAll('*/', '* /')} */`);
      });
      return `${sql.trim()};`;
   });
}

/** Saves the changed cells of the grid. `reload`: what is stored can differ from what the grid shows */
export async function updateRows (client: DatabaseClient, params: TableRowsUpdateParams, { tabUid, readFile }: { tabUid: string; readFile: ReadFile }) {
   const types = await columnTypes(client, params, params.rows.map(({ orgRow }) => orgRow));
   const updates = params.rows.map(row => rowUpdate(client, params, row, types, readFile));

   await inTransaction(client, params, tabUid, async (run, onChanged) => {
      for (const { row, where, query } of updates) {
         // Right before each one: a change can make two rows equal
         await checkFound(client, params, where, { min: 1, max: 1, isLimited: true }, run);
         await checkUnchanged(client, params, row, where, run);
         await query.run(run);
         onChanged();
      }
   });

   if (updates.some(({ reload }) => reload)) return { reload: true };
   for (const { row } of updates)
      if (await isStoredOtherwise(client, params, row).catch(() => true)) return { reload: true };
   return { reload: false };
}

/** Deletes the rows selected in the grid */
export async function deleteRows (client: DatabaseClient, params: TableDeleteParams, { tabUid }: { tabUid: string }) {
   const { schema, table, primary, rows } = params;
   const types = await columnTypes(client, params, rows);
   /** `times`: how many times the statement runs, for rows equal in what is shown */
   const targets: { where: Where; min: number; max: number; limit: number; times: number }[] = [];

   const byKey = rows.filter(row => hasKey(params, row));
   if (byKey.length) {
      const keys = [...new Set(byKey.map(row => rowValueLiteral(client.dialect, row[primary])))];
      targets.push({ where: { [primary]: `IN (${keys.join(',')})` }, min: keys.length, max: byKey.length, limit: byKey.length, times: 1 });
   }

   const byValues = new Map<string, Where[]>();
   for (const row of rows.filter(row => !hasKey(params, row))) {
      const where = rowWhere(client, params, row, types);
      const key = JSON.stringify(where);
      byValues.set(key, [...byValues.get(key) ?? [], where]);
   }
   for (const { 0: where, length } of byValues.values())
      targets.push({ where, min: 1, max: length, limit: 1, times: length });

   await inTransaction(client, params, tabUid, async (run, onChanged) => {
      // All of them before the first deletion
      for (const { where, min, max, limit } of targets)
         await checkFound(client, params, where, { min, max, isLimited: limit === 1 }, run);

      for (const { where, limit, times } of targets) {
         for (let i = 0; i < times; i++) {
            await client.schema(schema).delete(table).where(where).limit(limit).run(run);
            onChanged();
         }
      }
   });
}
