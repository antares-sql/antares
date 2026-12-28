import sqliteTypes from '../data-types/sqlite';
import { Customizations } from '../interfaces/customizations';
import { DATA_FILE_TYPES } from '../libs/fileDatabases';
import { defaults } from './defaults';

export const customizations: Customizations = {
   ...defaults,
   dataTypes: sqliteTypes,
   indexTypes: [
      'PRIMARY',
      'INDEX',
      'UNIQUE'
   ],
   foreignActions: [
      'RESTRICT',
      'CASCADE',
      'SET NULL',
      'NO ACTION'
   ],
   // Core
   // No memoryDatabase: tabs with autocommit off, exports and imports open the file again and would find an empty database
   fileConnection: true,
   newDatabaseFile: ['db', 'sqlite', 'sqlite3'],
   // Structure
   schemas: false,
   tables: true,
   views: true,
   triggers: true,
   // Settings
   elementsWrapper: '"',
   stringsWrapper: '\'',
   currentDefaults: {
      DATE: 'CURRENT_DATE',
      TIME: 'CURRENT_TIME',
      DATETIME: 'CURRENT_TIMESTAMP'
   },
   tableAdd: true,
   dataImport: DATA_FILE_TYPES,
   parquetExport: true,
   attachDatabases: ['sqlite'],
   editAttached: true,
   explain: true,
   importTypes: {
      integer: 'INTEGER',
      bigint: 'INTEGER',
      double: 'REAL',
      decimal: { type: 'NUMERIC', maxPrecision: 1000 },
      text: { type: 'TEXT', maxLength: null, long: 'TEXT' },
      boolean: { type: 'BOOLEAN' },
      date: 'DATE',
      time: 'TIME',
      timestamp: 'DATETIME',
      timestamptz: 'DATETIME',
      blob: 'BLOB',
      json: 'TEXT'
   },
   tableDuplicate: true,
   viewAdd: true,
   triggerAdd: true,
   schemaEdit: false,
   schemaExport: true,
   exportByChunks: true,
   schemaImport: true,
   schemaCompare: true,
   schemaMigration: true,
   copyTo: ['sqlite'],
   conversion: {
      types: {
         smallint: 'INTEGER',
         real: 'REAL',
         longText: 'TEXT',
         // Stored as floats when they are not integers
         decimal: { type: 'NUMERIC', maxPrecision: 15, maxScale: 15 }
      },
      fraction: 9,
      sameNameIgnoringCase: true,
      inlineForeignKeys: true,
      autoIncrement: 'primaryKey',
      comments: false
   },
   tableSettings: true,
   tableRealCount: true,
   tableDdl: true,
   viewSettings: true,
   triggerSettings: true,
   indexes: true,
   partialIndexes: true,
   generatedColumns: true,
   generatedStorages: ['VIRTUAL', 'STORED'],
   foreigns: true,
   sortableFields: true,
   autoIncrement: true,
   nullable: true,
   nullablePrimary: true,
   triggerSql: 'BEGIN\r\n\r\nEND',
   readOnlyMode: true,
   connectionIcon: 'brand:sqlite',
   sqlDialect: 'sqlite'
};
