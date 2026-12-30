import customizations from 'common/customizations';
import { ARRAY, BINARY, BIT, BLOB, BOOLEAN, BYTES_OR_TEXT, DATE, DATETIME, FLOAT, LONG_TEXT, NUMBER, TEXT, TIME } from 'common/fieldTypes';
import { FileImportParams, InsertRowsParams } from 'common/interfaces/tableApis';
import { TaskProgress } from 'common/interfaces/tasks';
import { binaryValue, textBytes } from 'common/libs/binaryValue';
import { bitText } from 'common/libs/bitText';
import { exactJsonValue } from 'common/libs/exactJson';
import { isSpatialType, PLAIN_NUMBER } from 'common/libs/sqlLiterals';
import * as fs from 'fs';

import { DatabaseClient, hasCapability, tableHasTransactions } from '../db/core/contracts';
import { QueryDialect } from '../db/core/QueryDialect';
import { DataFileColumn } from '../db/engines/duckdb/DuckDBDataFiles';
import { generateRowValues, loadForeignSamples, toSqlRow } from '../fakeRows';
import { insertRows, refusedRow } from './blockInsert';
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

const TRUE = /^(?:true|t|1|yes|y)$/i;
const FALSE = /^(?:false|f|0|no|n)$/i;

/** Text of a point or a circle of PostgreSQL, that the old versions exported as { x, y } and { x, y, radius } */
const geometryText = ({ x, y, radius, ...others }: Record<string, unknown>): string | null => x === undefined || y === undefined || Object.keys(others).length
   ? null
   : radius === undefined ? `(${x},${y})` : `<(${x},${y}),${radius}>`;

/** Elements of an array written as JSON in a file: the bytes are objects there */
const arrayElements = (values: unknown[]): unknown[] => values.map(value => {
   if (Array.isArray(value)) return arrayElements(value);
   if (!value || typeof value !== 'object') return value;
   const plain = JSON.parse(JSON.stringify(value));
   return binaryValue(plain) ?? geometryText(plain) ?? value;
});

/**
 * A value of the file (text) as an SQL literal. Unlike the values typed in the app, nothing is written unquoted unless
 * it's a plain number or a boolean, and no value is taken for the path of a file to read: a file can come from anyone.
 * What doesn't fit the type is quoted, and the database refuses it with its own message.
 */
export function fileValueSql (dialect: QueryDialect, type: string, value: string | null, hexBytes = false): string {
   if (value === null) return 'NULL';
   // Bytes of the file, in hexadecimal: as bytes into a binary column, as their hexadecimal text elsewhere
   const isBinary = [...BLOB, ...BINARY, ...BYTES_OR_TEXT].includes(type);
   if (hexBytes) {
      if (BIT.includes(type)) return dialect.literals.bits(bitText([...Buffer.from(value, 'hex')]));
      return isBinary || type === 'SQL_VARIANT' ? dialect.literals.blob(Buffer.from(value, 'hex'), true) : dialect.quoteString(value);
   }
   const text = value.trim();
   // Bytes written in a text file. Any other text goes in the column as it is
   const bytes = isBinary || BIT.includes(type) ? textBytes(text) : null;
   if (bytes) return isBinary ? dialect.literals.blob(bytes, true) : dialect.literals.bits(bitText([...bytes]));

   if (ARRAY.includes(type) && text.startsWith('[')) {
      const values = exactJsonValue(text); // Not the text of an array with its bounds: [0:1]={1,2}
      if (Array.isArray(values)) return dialect.literals.ofColumn(arrayElements(values), { type, isArray: true });
   }

   if (['POINT', 'CIRCLE'].includes(type) && text.startsWith('{')) {
      const geometry = exactJsonValue(text);
      const shape = geometry && typeof geometry === 'object' && geometryText(geometry as Record<string, unknown>);
      if (shape) return dialect.quoteString(shape);
   }

   if ([...NUMBER, ...FLOAT].includes(type)) {
      if (PLAIN_NUMBER.test(text)) return dialect.numberLiteral(text, type);
      if (/^(?:true|false)$/i.test(text)) return /^true$/i.test(text) ? '1' : '0'; // Booleans of the engines without them
      return dialect.literals.numberText(value);
   }
   if (BOOLEAN.includes(type) && (TRUE.test(text) || FALSE.test(text))) return dialect.literals.boolean(TRUE.test(text));
   if (BIT.includes(type) && /^[01]+$/.test(text)) return dialect.literals.bits(text);
   if ([...DATE, ...DATETIME, ...TIME].includes(type)) return dialect.literals.dateTime(value, type);
   if (isSpatialType(type)) return dialect.literals.spatial(value, type);
   if (LONG_TEXT.includes(type)) return dialect.literals.longText(value);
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
      await insertRows(client, tabUid, rows, rows => query(rows).toSQL());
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

   try {
      if (hasCapability(client, 'strictWrites')) await client.useStrictWrites(tabUid);
      await reader.read(params.file, {
         blockSize,
         signal,
         targets: fileKeys.map(key => ({
            column: params.row[key].params?.column as string,
            type: params.fields[key],
            nestedJson: customizations[client._client].nestedJsonExport,
            datesAsText: customizations[client._client].datesAsText
         })),
         onBlock: async (block, columns: DataFileColumn[]) => {
            if (!indexes) {
               indexes = fileKeys.map((key, i) => {
                  const name = params.row[key].params?.column;
                  // The columns are the ones asked for, or all of the file
                  const index = columns[i]?.name === name ? i : columns.findIndex(column => column.name === name);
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
               const failing = undoable ? await refusedRow(rows, run) : null;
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
