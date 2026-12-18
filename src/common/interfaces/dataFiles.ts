export type CsvEncoding = 'utf-8' | 'utf-16' | 'latin-1' | 'windows-1252';

/** How to read a CSV, where it can't be told from its extension */
export interface CsvOptions {
   encoding: CsvEncoding;
   /** With the comma, the dot separates the thousands */
   decimal: '.' | ',';
}

export interface DataFileParams {
   /** Path of the file */
   file: string;
   /** Detected from the content when missing; ignored by the files that are not CSV */
   options?: CsvOptions;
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
