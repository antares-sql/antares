import { Customizations } from 'common/interfaces/customizations';

/** Path of a database that lives in memory, lost when disconnecting (the one of SQLite and DuckDB) */
export const MEMORY_DATABASE = ':memory:';

export const isMemoryDatabase = (databasePath?: string) => databasePath === MEMORY_DATABASE;

type DataFiles = Pick<Customizations, 'dataFiles' | 'dataFileQuery'>;

/** The engine reads this file with a query (e.g. a Parquet or a CSV) */
export const isDataFile = ({ dataFiles }: DataFiles, filePath: string) =>
   !!dataFiles?.some(extension => filePath.toLowerCase().endsWith(`.${extension}`));

/** Query with the content of a data file */
export const buildDataFileQuery = ({ dataFileQuery }: DataFiles, filePath: string) =>
   dataFileQuery.replace('{file}', () => `'${filePath.replace(/'/g, '\'\'')}'`);
