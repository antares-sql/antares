import { BINARY, BIT, BLOB, BOOLEAN, DATE, DATETIME, FLOAT, LONG_TEXT, NUMBER, TEXT, TIME } from 'common/fieldTypes';
import { FileImportParams, InsertRowsParams } from 'common/interfaces/tableApis';
import { TaskProgress } from 'common/interfaces/tasks';
import * as fs from 'fs';

import { DatabaseClient, hasCapability, tableHasTransactions } from '../db/core/contracts';
import { QueryDialect } from '../db/core/QueryDialect';
import { DataFileColumn } from '../db/engines/duckdb/DuckDBDataFiles';
import { generateRowValues, loadForeignSamples, toSqlRow } from '../fakeRows';
import { DataFileReader, FileRow, isBinaryColumn } from './DataFileReader';

export interface FileImportOptions {
   reader: Pick<DataFileReader, 'count' | 'read'>;
   /** Connection of its own, with the transaction of the import */
   tabUid: string;
   signal?: AbortSignal;
   onProgress?: (progress: TaskProgress) => void;
   blockSize?: number;
}

/** Rows of one INSERT: SQL Server accepts at most 1000 */
export const IMPORT_BLOCK_ROWS = 500;

const isFileColumn = (column: InsertRowsParams['row'][string]) => column.group === 'file';

const NUMERIC = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const TRUE = /^(?:true|t|1|yes|y)$/i;
const FALSE = /^(?:false|f|0|no|n)$/i;

/**
 * A value of the file (text) as an SQL literal. Unlike the values typed in the app, nothing is written unquoted unless
 * it's a plain number or a boolean, and no value is taken for the path of a file to read: a file can come from anyone.
 * What doesn't fit the type is quoted, and the database refuses it with its own message.
 */
export function fileValueSql (dialect: QueryDialect, type: string, value: string | null, hexBytes = false): string {
   if (value === null) return 'NULL';
   // Bytes of the file, in hexadecimal: as bytes into a binary column, as their hexadecimal text elsewhere
   if (hexBytes) return [...BLOB, ...BINARY].includes(type) ? dialect.blobLiteral(Buffer.from(value, 'hex')) : dialect.quoteString(value);
   const text = value.trim();

   if ([...NUMBER, ...FLOAT].includes(type)) {
      if (NUMERIC.test(text)) return text;
      if (/^(?:true|false)$/i.test(text)) return /^true$/i.test(text) ? '1' : '0'; // Booleans of the engines without them
   }
   if (BOOLEAN.includes(type) && (TRUE.test(text) || FALSE.test(text))) return dialect.booleanLiteral(TRUE.test(text));
   if (BIT.includes(type) && /^[01]+$/.test(text)) return dialect.bitLiteral(text);
   if ([...DATE, ...DATETIME, ...TIME].includes(type)) return dialect.dateTimeLiteral(value);
   return dialect.quoteString(value);
}

/**
 * Counters of the numbered columns given a value past the values written: else the next numbered row would take one
 * of them. The rows are already saved, so it never fails the import (a user without rights on the sequence, say).
 */
async function syncIdentities (client: DatabaseClient, params: FileImportParams) {
   if (!hasCapability(client, 'identitySync')) return;
   const columns = Object.keys(params.row).filter(key => NUMBER.includes(params.fields[key]));
   if (columns.length)
      await client.syncIdentities({ schema: params.schema, table: params.table, columns }).catch((): null => null);
}

/**
 * Writes the rows of a file into a table, with the other columns fixed or generated as in "Insert rows". In blocks,
 * in one transaction on a connection of its own: the first error or a cancellation undo everything. Resolves to the
 * rows written.
 */
export async function importFile (client: DatabaseClient, params: FileImportParams, options: FileImportOptions): Promise<number> {
   const { reader, tabUid, signal, onProgress, blockSize = IMPORT_BLOCK_ROWS } = options;
   const fileKeys = Object.keys(params.row).filter(key => isFileColumn(params.row[key]));
   const otherRow = Object.fromEntries(Object.entries(params.row).filter(([key]) => !fileKeys.includes(key)));
   const otherParams = { ...params, row: otherRow };

   const total = await reader.count(params.file);
   const foreignSamples = await loadForeignSamples(client, otherRow);
   const query = (rows: Record<string, string | number | boolean>[]) => client.schema(params.schema).into(params.table).insert(rows);
   const run = async (rows: Record<string, string | number | boolean>[]) => {
      if (client.dialect.multiRowInsert) return await query(rows).run({ tabUid, autocommit: false, split: false });
      // One statement per row, grouped by the engine (EXECUTE BLOCK)
      for (const sql of client.dialect.statementBlocks(rows.map(row => query([row]).toSQL())))
         await client.raw(sql, { tabUid, autocommit: false, split: false });
   };

   /** Empty cells of a CSV as empty text, into the columns that take it: a number or a date would refuse it */
   const emptyText = params.file.options?.emptyCells === 'text'
      ? fileKeys.map(key => [...TEXT, ...LONG_TEXT].includes(params.fields[key]))
      : fileKeys.map(() => false);

   let written = 0;
   let indexes: number[];
   /** The file column of each key holds bytes */
   let binary: boolean[];

   /** SQL literals of a block, the file columns in their place */
   const sqlRows = async (block: FileRow[]) => {
      const generated = await generateRowValues(otherParams, block.length, foreignSamples);
      return block.map((fileRow, i) => {
         const values = toSqlRow(client.dialect, otherParams, generated[i], fs.readFileSync);
         const row: Record<string, string | number | boolean> = {};
         for (const key in params.row) {
            const index = fileKeys.indexOf(key);
            row[key] = index >= 0
               ? fileValueSql(client.dialect, params.fields[key], fileRow[indexes[index]] ?? (emptyText[index] ? '' : null), binary[index])
               : values[key];
         }
         return row;
      });
   };

   /** Which row of the block the database refuses, inserted one at a time (then undone): null if none alone */
   const failingRow = async (rows: Record<string, string | number | boolean>[]) => {
      for (const [i, row] of rows.entries()) {
         try {
            await run([row]);
         }
         catch {
            return i;
         }
      }
      return null;
   };

   try {
      if (hasCapability(client, 'strictWrites')) await client.useStrictWrites(tabUid);
      await reader.read(params.file, {
         blockSize,
         signal,
         onBlock: async (block, columns: DataFileColumn[]) => {
            if (!indexes) {
               indexes = fileKeys.map(key => {
                  const name = params.row[key].params?.column;
                  const index = columns.findIndex(column => column.name === name);
                  if (index < 0) throw new Error(`The file has no column "${name}"`);
                  return index;
               });
               binary = indexes.map(index => isBinaryColumn(columns[index].type));
            }

            const rows = await sqlRows(block);
            try {
               await run(rows);
            }
            catch (err) {
               await client.rollbackTab(tabUid);
               // Without transactions (MyISAM) what was written stays: no rows inserted again to find the wrong one
               const undoable = await tableHasTransactions(client, params).catch(() => true);
               const failing = undoable ? await failingRow(rows).catch((): null => null) : null;
               const where = failing === null
                  ? `rows ${written + 1}–${written + block.length} of the file`
                  : `row ${written + failing + 1} of the file`;
               const kept = undoable ? '' : '. The table has no transactions: the rows written before the error stay in it';
               throw new Error(`${where[0].toUpperCase()}${where.slice(1)}: ${err.message ?? err}${kept}`);
            }

            written += block.length;
            onProgress?.({ rows: written, percentage: total ? Math.min(100, written / total * 100) : undefined });
         }
      });

      if (signal?.aborted) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
      await client.commitTab(tabUid);
      await syncIdentities(client, params);
      if (!written) onProgress?.({ rows: 0, percentage: 100 });
      return written;
   }
   catch (err) {
      await client.rollbackTab(tabUid).catch((): null => null);
      throw err;
   }
   finally {
      await client.destroyConnectionToCommit(tabUid);
   }
}
