import duckdbTypes from '../data-types/duckdb';
import { Customizations } from '../interfaces/customizations';
import { DATA_FILE_TYPES } from '../libs/fileDatabases';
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
   dataFiles: DATA_FILE_TYPES,
   dataImport: DATA_FILE_TYPES,
   importTypes: {
      integer: 'INTEGER',
      bigint: 'BIGINT',
      double: 'DOUBLE',
      decimal: { type: 'DECIMAL', maxPrecision: 38 },
      text: { type: 'VARCHAR', maxLength: null, long: 'VARCHAR' },
      boolean: { type: 'BOOLEAN' },
      date: 'DATE',
      time: 'TIME',
      timestamp: 'TIMESTAMP',
      timestamptz: 'TIMESTAMP WITH TIME ZONE',
      uuid: 'UUID',
      blob: 'BLOB',
      json: null
   },
   parquetExport: true,
   dataSummary: true,
   explain: true,
   explainAnalyze: true,
   attachDatabases: ['duckdb', 'sqlite', 'pg', 'mysql', 'maria'],
   extensions: true,
   readOnlyMode: true,
   cancelQueries: true,
   cancelAbortsTransaction: true,
   // Structure
   schemas: true,
   schemaDrop: true,
   tables: true,
   views: true,
   triggers: true,
   functions: true,
   sequences: true,
   schemaExport: true,
   exportSchemaCreation: true,
   schemaImport: true,
   schemaCompare: true,
   schemaMigration: true,
   copyTo: ['duckdb'],
   conversion: {
      types: {
         smallint: 'SMALLINT',
         real: 'FLOAT',
         longText: 'VARCHAR',
         decimal: { type: 'DECIMAL', maxPrecision: 38, maxScale: 38 },
         json: 'JSON',
         timestamptz: 'TIMESTAMP WITH TIME ZONE'
      },
      fraction: 6,
      sameNameIgnoringCase: true,
      inlineForeignKeys: true,
      orderedForeignKeys: true,
      autoIncrement: 'any',
      nonFinite: true,
      comments: true
   },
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
   functionAdd: true,
   functionSettings: true,
   functionTerm: 'macro',
   functionHeaderInSql: true,
   functionSql: '(a, b := 1) AS a + b',
   routineSecurity: false,
   functionCall: 'SELECT "{schema}"."{name}"({params})',
   tableFunctionCall: 'SELECT * FROM "{schema}"."{name}"({params})',
   sequenceAdd: true,
   connectionIcon: 'brand:duckdb',
   sqlDialect: 'duckdb',
   formatterLanguage: 'duckdb'
};
