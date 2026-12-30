import type { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api';
import { DataFileParams, DataFilePreview } from 'common/interfaces/dataFiles';
import { MEMORY_DATABASE } from 'common/libs/fileDatabases';
import { isNestedType } from 'common/libs/importTypes';

import { loadDuckDB } from '../db/engines/duckdb/DuckDBConnections';
import { DataFileColumn } from '../db/engines/duckdb/DuckDBDataFiles';
import { DuckDBDialect } from '../db/engines/duckdb/DuckDBDialect';
import { DuckDBFileInspector } from '../db/engines/duckdb/DuckDBFileInspector';

export type FileRow = (string | null)[];

export interface ReadOptions {
   /** Rows passed to `onBlock` at a time */
   blockSize?: number;
   /** Awaited before reading on: the rows are written while the file waits */
   onBlock: (rows: FileRow[], columns: DataFileColumn[]) => Promise<void>;
   signal?: AbortSignal;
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
      return await this._withConnection((_connection, files) => files.preview(params));
   }

   async count (params: DataFileParams): Promise<number> {
      return await this._withConnection(async (connection, files) => {
         const { source } = await files.importSource(params);
         const result = await connection.runAndReadAll(`SELECT count(*) AS n FROM ${source}`);
         return Number(result.getRowsJS()[0][0]);
      });
   }

   /** Length of the longest value of each column, as it will be read: to size the columns of a new table */
   async textLengths (params: DataFileParams): Promise<Record<string, number>> {
      return await this._withConnection(async (connection, files) => {
         const { source, columns, values } = await files.importSource(params);
         if (!columns.length) return {};
         const lengths = (values ?? textColumns(columns, params.nestedAsJson)).map((text, i) => `coalesce(max(length(${text})), 0) AS c${i}`);
         const row = (await connection.runAndReadAll(`SELECT ${lengths.join(', ')} FROM ${source}`)).getRowsJS()[0];
         return Object.fromEntries(columns.map(({ name }, i) => [name, Number(row[i])]));
      });
   }

   /** All the rows of the file, values as text (null for the empty ones), in blocks. Resolves to the rows read */
   async read (params: DataFileParams, { blockSize = 1000, onBlock, signal }: ReadOptions): Promise<{ columns: DataFileColumn[]; rows: number }> {
      return await this._withConnection(async (connection, files) => {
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

   /** Releases the memory of DuckDB; opened again at the next use */
   async close () {
      const instance = this._instance;
      this._instance = null;
      if (instance) (await instance.catch((): null => null))?.closeSync();
   }
}

/** One for the main process */
export const dataFileReader = new DataFileReader();
