import { Customizations } from 'common/interfaces/customizations';

/** Path of a database that lives in memory, lost when disconnecting (the one of SQLite and DuckDB) */
export const MEMORY_DATABASE = ':memory:';

export const isMemoryDatabase = (databasePath?: string) => databasePath === MEMORY_DATABASE;

type DataFiles = Pick<Customizations, 'dataFiles'>;

const extensionOf = ({ dataFiles }: DataFiles, filePath: string) =>
   dataFiles?.filter(extension => filePath.toLowerCase().endsWith(`.${extension}`)).sort((a, b) => b.length - a.length)[0];

/** Data files DuckDB reads: to query them in place with DuckDB, to import them into the tables of any engine */
export const DATA_FILE_TYPES = ['parquet', ...['csv', 'tsv', 'json', 'jsonl', 'ndjson'].flatMap(type => [type, `${type}.gz`, `${type}.zst`])];

/** The engine reads this file with a query (e.g. a Parquet or a CSV) */
export const isDataFile = (customizations: DataFiles, filePath: string) => !!extensionOf(customizations, filePath);

/** Text with separators, also compressed: its encoding and number format are options */
export const isCsvFile = (filePath: string) => /\.(csv|tsv)(\.\w+)?$/i.test(filePath);

export const fileName = (filePath: string) => filePath.split(/[\\/]/).pop();

/** Name of the table for the content of a file: no extension, and no characters that would need quotes */
export const tableNameOf = (customizations: DataFiles & Pick<Customizations, 'dataImport'>, filePath: string) => {
   const extension = extensionOf({ dataFiles: customizations.dataFiles ?? customizations.dataImport }, filePath);
   const name = extension ? fileName(filePath).slice(0, -extension.length - 1) : fileName(filePath);
   return name.replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '') || 'data';
};
