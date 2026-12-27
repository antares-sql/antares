import firebirdTypes from '../data-types/firebird';
import { Customizations } from '../interfaces/customizations';
import { DATA_FILE_TYPES } from '../libs/fileDatabases';
import { defaults } from './defaults';

export const customizations: Customizations = {
   ...defaults,
   // Defaults
   defaultPort: 3050,
   defaultUser: 'SYSDBA',
   defaultDatabase: null,
   minSupportedVersion: '3.0',
   dataTypes: firebirdTypes,
   indexTypes: [
      'PRIMARY',
      'INDEX',
      // 'CHECK',
      'UNIQUE'
   ],
   foreignActions: [
      'RESTRICT',
      'NO ACTION',
      'CASCADE',
      'SET NULL',
      'SET DEFAULT'
   ],
   // Core
   database: true,
   collations: false,
   engines: false,
   connectionSchema: false,
   sslConnection: false,
   sshConnection: false,
   fileConnection: false,
   cancelQueries: false,
   // Tools
   processesList: false,
   usersManagement: true,
   // Structure
   schemas: false,
   tables: true,
   views: true,
   triggers: true,
   routines: true,
   functions: false,
   schemaExport: true,
   schemaImport: true,
   copyTo: ['firebird'],
   // Settings
   elementsWrapper: '"',
   stringsWrapper: '\'',
   currentDefaults: {
      DATE: 'CURRENT_DATE',
      TIME: 'CURRENT_TIME',
      TIMESTAMP: 'CURRENT_TIMESTAMP',
      'TIME WITH TIME ZONE': 'CURRENT_TIME',
      'TIMESTAMP WITH TIME ZONE': 'CURRENT_TIMESTAMP'
   },
   tableAdd: true,
   dataImport: DATA_FILE_TYPES,
   parquetExport: true,
   explain: true,
   importTypes: {
      integer: 'INTEGER',
      bigint: 'BIGINT',
      double: 'DOUBLE PRECISION',
      decimal: { type: 'DECIMAL', maxPrecision: 18 },
      text: { type: 'VARCHAR', maxLength: 8000, long: 'BLOB' },
      boolean: { type: 'BOOLEAN' },
      date: 'DATE',
      time: 'TIME',
      timestamp: 'TIMESTAMP',
      timestamptz: 'TIMESTAMP WITH TIME ZONE',
      blob: 'BLOB',
      json: 'BLOB'
   },
   tableSettings: true,
   tableRealCount: true,
   viewAdd: true,
   viewSettings: true,
   triggerAdd: true,
   triggerMultipleEvents: true,
   triggerSql: 'BEGIN\r\n\r\nEND',
   routineAdd: true,
   procedureContext: true,
   procedureContextValues: ['IN', 'OUT'],
   procedureSql: 'BEGIN\r\n\r\nEND',
   parametersLength: true,
   indexes: true,
   foreigns: true,
   nullable: true,
   procedureCall: 'EXECUTE PROCEDURE "{name}"({params})',
   connectionIcon: 'brand:firebird',
   sqlDialect: 'firebird',
   // COMPUTED BY columns
   generatedColumns: true,
   generatedStorages: ['VIRTUAL'],
   versionOverrides: [
      // CREATE INDEX ... WHERE
      { minVersion: '5.0', customizations: { partialIndexes: true } }
   ]
};
