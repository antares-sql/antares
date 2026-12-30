import type { DuckDBConnection } from '@duckdb/node-api';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { RowsBatch } from '../db/core/contracts';
import { uniqueColumnNames } from '../db/core/resultRows';
import { loadDuckDB } from '../db/engines/duckdb/DuckDBConnections';
import { cellText, decimalType, keepsValue, typeCandidates } from './parquetColumns';

export interface ParquetWriteOptions {
   /** Rows written so far, after each block */
   onRows?: (rows: number) => void;
   /** Checked after each block: the file is not written */
   isCancelled?: () => boolean;
}

export class ExportCancelledError extends Error {
   constructor () {
      super('Export cancelled');
      this.name = 'ExportCancelledError';
   }
}

const quoteString = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;
const quoteName = (value: string) => `"${value.replaceAll('"', '""')}"`;
const column = (i: number) => `c${i}`;

const firstRow = async (connection: DuckDBConnection, sql: string) => (await connection.runAndReadAll(sql)).getRows()[0] ?? [];

/**
 * Writes the rows of any engine to a Parquet file, block by block: DuckDB keeps them in a database file of its own
 * (not in memory), as text, then writes the file with the type of each column that keeps all its values.
 * The file is written next to the target and renamed at the end: a failed or cancelled export leaves the target as it was.
 */
export async function writeParquet (batches: AsyncIterable<RowsBatch>, file: string, options: ParquetWriteOptions = {}): Promise<number> {
   const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-parquet-'));
   const partial = `${file}.${randomBytes(4).toString('hex')}.tmp`;
   const duckdb = await loadDuckDB();
   const instance = await duckdb.DuckDBInstance.create(path.join(dir, 'rows.duckdb'));
   const connection = await instance.connect();
   let isWritten = false;

   try {
      let fields: RowsBatch['fields'] = null;
      let names: string[] = [];
      // A column is binary when all its values are bytes: with texts too (SQLite, SQL_VARIANT) it's a text
      let kinds: { bytes: boolean; others: boolean }[] = [];
      let appender: Awaited<ReturnType<DuckDBConnection['createAppender']>> = null;
      let count = 0;

      for await (const batch of batches) {
         if (!fields) {
            fields = batch.fields;
            if (!fields.length) throw new Error('The query returns no rows to export');
            names = uniqueColumnNames(fields.map((field, i) => field.name || `column${i + 1}`));
            kinds = fields.map(() => ({ bytes: false, others: false }));
            await connection.run(`CREATE TABLE rows (${fields.map((_f, i) => `${column(i)} VARCHAR`).join(', ')})`);
            appender = await connection.createAppender('rows');
         }

         for (const row of batch.rows) {
            for (let i = 0; i < fields.length; i++) {
               const value = row[i];
               const text = cellText(value);
               if (text === null) appender.appendNull();
               else {
                  kinds[i][value instanceof Uint8Array ? 'bytes' : 'others'] = true;
                  appender.appendVarchar(text);
               }
            }
            appender.endRow();
         }
         appender.flushSync();
         count += batch.rows.length;
         options.onRows?.(count);
         if (options.isCancelled?.()) throw new ExportCancelledError();
      }
      appender?.closeSync();
      if (!fields) throw new Error('The query returns no rows to export');

      const types = await columnTypes(connection, fields.map((field, i) => kinds[i].bytes ? [kinds[i].others ? 'VARCHAR' : 'BLOB'] : typeCandidates(field.type)));
      const select = types.map((type, i) => {
         const expression = type === 'BLOB' ? `from_hex(substr(${column(i)}, 3))` : type === 'VARCHAR' ? column(i) : `CAST(${column(i)} AS ${type})`;
         return `${expression} AS ${quoteName(names[i])}`;
      });
      await connection.run(`COPY (SELECT ${select.join(', ')} FROM rows) TO ${quoteString(partial)} (FORMAT parquet)`);
      fs.renameSync(partial, file);
      isWritten = true;
      return count;
   }
   finally {
      connection.closeSync();
      instance.closeSync();
      if (!isWritten) fs.rmSync(partial, { force: true });
      fs.rmSync(dir, { recursive: true, force: true });
   }
}

/** The first type of each column that keeps every value of it: the last candidate is always text */
async function columnTypes (connection: DuckDBConnection, candidates: string[][]): Promise<string[]> {
   // DECIMAL as wide as the values: digits before and after the point of the widest ones
   const decimals = candidates.flatMap((list, i) => list[0] === 'DECIMAL' ? [i] : []);
   if (decimals.length) {
      // part 1: before the point, part 2: after it
      const digits = (i: number, part: 1 | 2) =>
         `coalesce(max(length(regexp_replace(split_part(${column(i)}, '.', ${part}), '[^0-9]', '', 'g'))), 0)`;
      const stats = await firstRow(connection, `SELECT ${decimals.map(i => `${digits(i, 1)}, ${digits(i, 2)}`).join(', ')} FROM rows`);
      decimals.forEach((i, n) => {
         const type = decimalType(Number(stats[n * 2]), Number(stats[n * 2 + 1]));
         candidates[i] = type ? [type, ...candidates[i].slice(1)] : candidates[i].slice(1);
      });
   }

   const chosen = candidates.map(list => [...list]);
   for (let round = 0; round < 4; round++) {
      const checked = chosen.flatMap((list, i) => list.length > 1 && list[0] !== 'BLOB' ? [i] : []);
      if (!checked.length) break;
      const failures = await firstRow(connection, `SELECT ${checked
         .map(i => `count(*) FILTER (WHERE ${column(i)} IS NOT NULL AND NOT (${keepsValue(column(i), chosen[i][0])}))`)
         .join(', ')} FROM rows`);
      let changed = false;
      checked.forEach((i, n) => {
         if (Number(failures[n]) > 0) {
            chosen[i].shift();
            changed = true;
         }
         else chosen[i] = [chosen[i][0]];
      });
      if (!changed) break;
   }
   return chosen.map(list => list[0]);
}
