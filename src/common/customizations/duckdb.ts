import duckdbTypes from '../data-types/duckdb';
import { Customizations } from '../interfaces/customizations';
import { defaults } from './defaults';

/** DuckDB: a file database like SQLite, with schemas, types and catalog closer to PostgreSQL */
export const customizations: Customizations = {
   ...defaults,
   preview: true,
   dataTypes: duckdbTypes,
   indexTypes: [
      'PRIMARY',
      'INDEX',
      'UNIQUE'
   ],
   // CASCADE, SET NULL and SET DEFAULT are refused
   foreignActions: [
      'NO ACTION',
      'RESTRICT'
   ],
   // Core
   fileConnection: true,
   newDatabaseFile: ['duckdb', 'db'],
   memoryDatabase: true,
   dataFiles: ['parquet', ...['csv', 'tsv', 'json', 'jsonl', 'ndjson'].flatMap(type => [type, `${type}.gz`, `${type}.zst`])],
   parquetExport: true,
   dataSummary: true,
   attachDatabases: ['duckdb', 'sqlite', 'pg', 'mysql', 'maria'],
   readOnlyMode: true,
   cancelQueries: true,
   // Structure
   schemas: true,
   schemaDrop: true,
   tables: true,
   views: true,
   triggers: true,
   schemaExport: true,
   schemaImport: true,
   exportByChunks: true,
   // Misc
   elementsWrapper: '"',
   stringsWrapper: '\'',
   currentDefaults: {
      DATE: 'current_date',
      TIME: 'current_localtime()',
      TIMESTAMP: 'current_localtimestamp()',
      TIMESTAMP_S: 'current_localtimestamp()',
      TIMESTAMP_MS: 'current_localtimestamp()',
      TIMESTAMP_NS: 'current_localtimestamp()',
      'TIMESTAMP WITH TIME ZONE': 'now()'
   },
   tableAdd: true,
   tableSettings: true,
   tableDuplicate: true,
   tableRealCount: true,
   tableDdl: true,
   tableCheck: true,
   indexes: true,
   foreigns: true,
   generatedColumns: true,
   generatedStorages: ['VIRTUAL'],
   sortableFields: true,
   nullable: true,
   comment: true,
   viewAdd: true,
   viewSettings: true,
   triggerAdd: true,
   triggerSettings: true,
   // Trigger names are unique in their table, not in the schema
   triggerTableInName: true,
   triggerSql: 'FOR EACH STATEMENT\r\n   ',
   connectionIcon: 'brand:duckdb',
   sqlDialect: 'duckdb',
   formatterLanguage: 'duckdb'
};
