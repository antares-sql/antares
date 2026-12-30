import type { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api';
import { DataFileParams, DataFilePreview } from 'common/interfaces/dataFiles';
import { MEMORY_DATABASE } from 'common/libs/fileDatabases';
import { isNestedType } from 'common/libs/importTypes';

import { loadDuckDB } from '../db/engines/duckdb/DuckDBConnections';
import { DataFileColumn } from '../db/engines/duckdb/DuckDBDataFiles';
import { DuckDBDialect } from '../db/engines/duckdb/DuckDBDialect';
import { DuckDBFileInspector, PREVIEW_ROWS } from '../db/engines/duckdb/DuckDBFileInspector';
import { FileTarget, isJsonFile, jsonColumns, jsonCount, jsonRows } from './JsonFileReader';

export type FileRow = (string | null)[];

export interface ReadOptions {
   /** Rows passed to `onBlock` at a time */
   blockSize?: number;
   /** Awaited before reading on: the rows are written while the file waits */
   onBlock: (rows: FileRow[], columns: DataFileColumn[]) => Promise<void>;
   signal?: AbortSignal;
   /** Columns to read from a JSON file, with their use: the rows have only them, in this order. All when missing */
   targets?: FileTarget[];
}

const dialect = new DuckDBDialect();

/** Each column as text: bytes in hexadecimal (`isBinaryColumn`), nested values as JSON if asked, JSON as it's written */
const textColumns = (columns: DataFileColumn[], nestedAsJson?: boolean) => columns.map(({ name, type }) => {
   const column = dialect.quoteIdentifier(name);
   if (isBinaryColumn(type)) return `hex(${column})`;
   return nestedAsJson && isNestedType(type) && type !== 'JSON' ? `to_json(${column})::VARCHAR` : `${column}::VARCHAR`;
});

/** Columns of bytes (e.g. of a Parquet file): the reader gives their values in hexadecimal */
export const isBinaryColumn = (type: string) => type === 'BLOB';

const allColumns = (columns: DataFileColumn[]): FileTarget[] => columns.map(({ name }) => ({ column: name }));

const abortError = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });

/**
 * Reads the files to import into any engine: DuckDB in memory, apart from the connections, detects separators,
 * encoding, number format and types once for every engine. Loaded at the first use (the library is over 60 MB);
 * the rows come in blocks, the file is never held in memory.
 */
export class DataFileReader {
   private _instance: Promise<DuckDBInstance> | null = null;

   private async _withConnection<T> (fn: (connection: DuckDBConnection, files: DuckDBFileInspector) => Promise<T>) {
      if (!this._instance) {
         this._instance = loadDuckDB().then(duckdb => duckdb.DuckDBInstance.create(MEMORY_DATABASE));
         this._instance.catch(() => {
            this._instance = null;
         });
      }
      const connection = await (await this._instance).connect();
      const files = new DuckDBFileInspector({
         rows: async sql => (await connection.runAndReadAll(sql)).getRowObjectsJS() as Record<string, unknown>[]
      });
      try {
         return await fn(connection, files);
      }
      finally {
         connection.closeSync();
      }
   }

   async preview (params: DataFileParams): Promise<DataFilePreview> {
      return await this._withConnection(async (connection, files) => {
         if (!isJsonFile(params.file)) return await files.preview(params);
         const columns = await jsonColumns(files, params.file);
         const rows: FileRow[] = [];
         for await (const block of jsonRows(connection, files, params, columns, allColumns(columns))) {
            rows.push(...block.slice(0, PREVIEW_ROWS - rows.length));
            if (rows.length === PREVIEW_ROWS) break;
         }
         return { options: null, columns, rows };
      });
   }

   async count (params: DataFileParams): Promise<number> {
      return await this._withConnection(async (connection, files) => {
         const query = isJsonFile(params.file) ? jsonCount(params.file) : `SELECT count(*) AS n FROM ${(await files.importSource(params)).source}`;
         const result = await connection.runAndReadAll(query);
         return Number(result.getRowsJS()[0][0]);
      });
   }

   /** Length of the longest value of each column, as it will be read: to size the columns of a new table */
   async textLengths (params: DataFileParams): Promise<Record<string, number>> {
      return await this._withConnection(async (connection, files) => {
         if (isJsonFile(params.file)) {
            const columns = await jsonColumns(files, params.file);
            const lengths = columns.map(() => 0);
            for await (const rows of jsonRows(connection, files, params, columns, allColumns(columns))) {
               for (const row of rows) {
                  row.forEach((text, i) => {
                     // The characters, not the units of JavaScript: only a longer text can change the result
                     if (text !== null && text.length > lengths[i]) lengths[i] = Math.max(lengths[i], [...text].length);
                  });
               }
            }
            return Object.fromEntries(columns.map(({ name }, i) => [name, lengths[i]]));
         }

         const { source, columns, values } = await files.importSource(params);
         if (!columns.length) return {};
         const lengths = (values ?? textColumns(columns, params.nestedAsJson)).map((text, i) => `coalesce(max(length(${text})), 0) AS c${i}`);
         const row = (await connection.runAndReadAll(`SELECT ${lengths.join(', ')} FROM ${source}`)).getRowsJS()[0];
         return Object.fromEntries(columns.map(({ name }, i) => [name, Number(row[i])]));
      });
   }

   /** All the rows of the file, values as text (null for the empty ones), in blocks. Resolves to the rows read */
   async read (params: DataFileParams, { blockSize = 1000, onBlock, signal, targets }: ReadOptions): Promise<{ columns: DataFileColumn[]; rows: number }> {
      return await this._withConnection(async (connection, files) => {
         if (isJsonFile(params.file)) return await this._readJson(connection, files, params, { blockSize, onBlock, signal, targets });

         const { source, columns, values } = await files.importSource(params);
         const result = await connection.stream(`SELECT ${(values ?? textColumns(columns, params.nestedAsJson)).join(', ')} FROM ${source}`);
         let block: FileRow[] = [];
         let rows = 0;

         try {
            for await (const chunk of result.yieldRowsJs()) {
               for (const row of chunk) {
                  block.push(row as FileRow);
                  if (block.length === blockSize) {
                     if (signal?.aborted) throw abortError();
                     await onBlock(block, columns);
                     rows += block.length;
                     block = [];
                  }
               }
            }
            if (signal?.aborted) throw abortError();
            if (block.length) {
               await onBlock(block, columns);
               rows += block.length;
            }
            return { columns, rows };
         }
         finally {
            result.closeSync?.(); // Not read to the end: it would block the connection
         }
      });
   }

   private async _readJson (connection: DuckDBConnection, files: DuckDBFileInspector, params: DataFileParams, { blockSize, onBlock, signal, targets }: ReadOptions) {
      const fileColumns = await jsonColumns(files, params.file);
      const read = targets ?? allColumns(fileColumns);
      const columns = read.map(({ column }) => {
         const found = fileColumns.find(({ name }) => name === column);
         if (!found) throw new Error(`The file has no column "${column}"`);
         return found;
      });
      let pending: FileRow[] = [];
      let rows = 0;
      const write = async (block: FileRow[]) => {
         if (signal?.aborted) throw abortError();
         await onBlock(block, columns);
         rows += block.length;
      };

      for await (const block of jsonRows(connection, files, params, fileColumns, read)) {
         pending = pending.length ? pending.concat(block) : block;
         let written = 0;
         for (; pending.length - written >= blockSize; written += blockSize) await write(pending.slice(written, written + blockSize));
         pending = pending.slice(written);
      }
      if (signal?.aborted) throw abortError();
      if (pending.length) await write(pending);
      return { columns, rows };
   }

   /** Releases the memory of DuckDB; opened again at the next use */
   async close () {
      const instance = this._instance;
      this._instance = null;
      if (instance) (await instance.catch((): null => null))?.closeSync();
   }
}

/** One for the main process */
export const dataFileReader = new DataFileReader();
