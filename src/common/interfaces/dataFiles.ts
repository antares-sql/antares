import { ExportFormat, ExportRowsArgs } from 'common/libs/exportRows';

export type CsvEncoding = 'utf-8' | 'utf-16' | 'latin-1' | 'windows-1252';

/** How to read a CSV, where it can't be told from its extension */
export interface CsvOptions {
   encoding: CsvEncoding;
   /** With the comma, the dot separates the thousands */
   decimal: '.' | ',';
   /** Empty cells imported into text columns as NULL (the default) or as empty text */
   emptyCells?: 'null' | 'text';
}

export interface DataFileParams {
   /** Path of the file */
   file: string;
   /** Detected from the content when missing; ignored by the files that are not CSV */
   options?: CsvOptions;
   /** Lists, structs and maps read as JSON text, for engines without these types */
   nestedAsJson?: boolean;
}

export interface DataFilePreview {
   /** Options in use, null when the file is not a CSV */
   options: CsvOptions | null;
   columns: { name: string; type: string }[];
   /** First rows, values as text */
   rows: (string | null)[][];
}

export interface TableFromFileParams extends DataFileParams {
   schema: string;
   table: string;
   /** Runs like a query of this tab: it can be cancelled */
   tabUid?: string;
}

/** Rows to export or to summarize: the ones of a table tab, with its filters, order and columns, or the result of a query */
export type RowsSource =
   | { type: 'query'; query: string }
   | {
      type: 'table';
      schema: string;
      table: string;
      where?: string[];
      sortParams?: { field?: string; dir?: string };
      /** All when missing */
      columns?: string[];
   };

export interface ParquetExportParams {
   source: RowsSource;
   file: string;
   overwrite: boolean;
   schema?: string;
   /** Connection of the query tab, with its temporary tables and transaction; for a table, an id of its own to cancel it */
   tabUid: string;
   autocommit?: boolean;
}

/** All the rows of a table or of a query to a CSV, JSON, SQL, PHP or Markdown file, written in main block by block */
export interface RowsExportParams extends ParquetExportParams {
   format: ExportFormat;
   /** Name of the table in SQL INSERT and of the PHP variable */
   table: string;
   csvOptions?: ExportRowsArgs['csvOptions'];
   sqlOptions?: ExportRowsArgs['sqlOptions'];
   /** Positions of the columns of the source left out of the file */
   omitColumns?: number[];
}
