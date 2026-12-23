import { CsvOptions, DataFileParams, DataFilePreview } from 'common/interfaces/dataFiles';
import { isCsvFile } from 'common/libs/fileDatabases';
import { open } from 'fs/promises';

import {
   CsvFormats,
   csvFormatsQuery,
   csvTextValue,
   DataFileColumn,
   dataFileSource,
   DEFAULT_CSV,
   hasDecimalComma,
   isEncodingError,
   otherEncodings,
   SAMPLE_ROWS,
   THOUSANDS_SAMPLE_ROWS
} from './DuckDBDataFiles';
import { DuckDBDialect } from './DuckDBDialect';

/** Where the statements run: the connection of a DuckDB client, or the reader of the files to import */
export interface FileQueryRunner {
   /** Rows of a query, values as they come */
   rows (sql: string): Promise<Record<string, unknown>[]>;
}

/** Number of preview rows */
export const PREVIEW_ROWS = 5;

/**
 * How DuckDB reads a data file: the encoding and the number format of a CSV (DuckDB detects separators, quotes and
 * dates, not these), and the source to select from. One logic for querying files in place and for importing them.
 */
export class DuckDBFileInspector {
   private readonly _runner: FileQueryRunner;
   private readonly _dialect: DuckDBDialect;

   constructor (runner: FileQueryRunner, dialect = new DuckDBDialect()) {
      this._runner = runner;
      this._dialect = dialect;
   }

   async describe (source: string): Promise<DataFileColumn[]> {
      const rows = await this._runner.rows(`DESCRIBE SELECT * FROM ${source}`);
      return rows.map(row => ({ name: String(row.column_name), type: String(row.column_type) }));
   }

   /** What to select from to read the file, with the types of the numbers DuckDB doesn't recognize in long files */
   async fileSource (file: string, options: CsvOptions | null): Promise<string> {
      const source = dataFileSource(this._dialect, file, options);
      if (options?.decimal !== ',') return source;

      const columns = await this.describe(source);
      const sampled = await this.describe(dataFileSource(this._dialect, file, options, { sampleRows: THOUSANDS_SAMPLE_ROWS }));
      const numbers = columns
         .filter(({ type }, i) => type === 'VARCHAR' && sampled[i]?.type === 'DOUBLE')
         .map(({ name }) => name);
      if (!numbers.length) return source;

      const typed = dataFileSource(this._dialect, file, options, { numbers });
      try {
         const values = numbers.map(name => `max(${this._dialect.quoteIdentifier(name)})`).join(', ');
         await this._runner.rows(`SELECT ${values} FROM (SELECT * FROM ${typed} LIMIT ${SAMPLE_ROWS})`);
         return typed;
      }
      catch {
         return source; // Some are texts, further on
      }
   }

   async detectCsvOptions (file: string): Promise<CsvOptions> {
      const candidates = [DEFAULT_CSV.encoding];
      let columns: DataFileColumn[];
      let encoding = DEFAULT_CSV.encoding;

      while (!columns) {
         encoding = candidates.shift();
         try {
            columns = await this.describe(dataFileSource(this._dialect, file, { ...DEFAULT_CSV, encoding }));
         }
         catch (err) {
            if (!isEncodingError(err)) throw err;
            if (encoding === DEFAULT_CSV.encoding) candidates.push(...otherEncodings(await firstBytes(file)));
            if (!candidates.length) throw err;
         }
      }

      const withComma = await this.fileSource(file, { encoding, decimal: ',' })
         .then(source => this.describe(source))
         .catch((): DataFileColumn[] => []);
      return { encoding, decimal: hasDecimalComma(columns, withComma) ? ',' : '.' };
   }

   /** The options given, or detected; null for the files that are not CSV */
   async fileOptions ({ file, options }: DataFileParams) {
      if (!isCsvFile(file)) return null;
      return options ?? await this.detectCsvOptions(file);
   }

   /** Source and columns of a file, with the options in use */
   async open (params: DataFileParams) {
      const options = await this.fileOptions(params);
      const source = await this.fileSource(params.file, options);
      return { options, source, columns: await this.describe(source) };
   }

   /**
    * Source and values of a file to import. A CSV is read as written, so that no value further on than the rows DuckDB
    * samples can stop the import or lose digits; its values come as in the preview (`csvTextValue`). The other files
    * have their own types. `values` is null for them: each column is given as text by the reader
    */
   async importSource (params: DataFileParams): Promise<{ source: string; columns: DataFileColumn[]; values: string[] | null }> {
      const { options, source, columns } = await this.open(params);
      if (!options) return { source, columns, values: null };

      const [formats] = await this._runner.rows(csvFormatsQuery(this._dialect, params.file, options)) as CsvFormats[];
      return {
         source: dataFileSource(this._dialect, params.file, options, { text: true }),
         columns,
         values: columns.map(column => csvTextValue(this._dialect, column, options, formats ?? {}))
      };
   }

   async preview (params: DataFileParams): Promise<DataFilePreview> {
      const { options, source, columns } = await this.open(params);
      const rows = await this._runner.rows(`SELECT COLUMNS(*)::VARCHAR FROM ${source} LIMIT ${PREVIEW_ROWS}`);
      return { options, columns, rows: rows.map(row => columns.map(({ name }) => (row[name] ?? null) as string | null)) };
   }
}

async function firstBytes (file: string) {
   const handle = await open(file);
   try {
      return (await handle.read(Buffer.alloc(2), 0, 2, 0)).buffer;
   }
   finally {
      await handle.close();
   }
}
