import firebirdTypes from '../data-types/firebird';
import { ConversionRules, Customizations } from '../interfaces/customizations';
import { DATA_FILE_TYPES } from '../libs/fileDatabases';
import { defaults } from './defaults';

/** Firebird 3: names of 31 bytes, decimals of 18 digits and no time zones */
const firebirdConversion: ConversionRules = {
   types: {
      smallint: 'SMALLINT',
      real: 'FLOAT',
      char: { type: 'CHAR', maxLength: 255 },
      binary: { type: 'VARCHAR({length}) CHARACTER SET OCTETS', maxLength: 1000 },
      longText: 'BLOB SUB_TYPE TEXT',
      decimal: { type: 'DECIMAL', maxPrecision: 18, maxScale: 18 }
   },
   fraction: 4,
   indexLength: 480, // A quarter of the default page (8 KB), up to 4 bytes for a character
   rowLength: 60000,
   nameLength: { max: 31, bytes: true },
   autoIncrement: 'one',
   comments: true
};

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
   schemaCompare: true,
   schemaMigration: true,
   copyTo: ['firebird'],
   conversion: firebirdConversion,
   // Settings
   elementsWrapper: '"',
   currentDefaults: {
      DATE: 'CURRENT_DATE',
      TIME: 'CURRENT_TIME',
      TIMESTAMP: 'CURRENT_TIMESTAMP',
      'TIME WITH TIME ZONE': 'CURRENT_TIME',
      'TIMESTAMP WITH TIME ZONE': 'CURRENT_TIMESTAMP'
   },
   tableAdd: true,
   temporaryTables: true,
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
   routineSecurity: false,
   procedureContext: true,
   procedureContextValues: ['IN', 'OUT'],
   procedureSql: 'BEGIN\r\n\r\nEND',
   parametersLength: true,
   parametersDefault: true,
   namedArguments: false,
   indexes: true,
   foreigns: true,
   nullable: true,
   procedureCall: 'EXECUTE PROCEDURE "{name}"{arguments}',
   connectionIcon: 'brand:firebird',
   sqlDialect: 'firebird',
   // COMPUTED BY columns
   generatedColumns: true,
   generatedStorages: ['VIRTUAL'],
   versionOverrides: [
      {
         minVersion: '4.0',
         customizations: {
            routineSecurity: true,
            routineSecurityValues: ['', 'DEFINER', 'INVOKER'],
            conversion: {
               ...firebirdConversion,
               types: {
                  ...firebirdConversion.types,
                  decimal: { type: 'DECIMAL', maxPrecision: 38, maxScale: 38 },
                  timestamptz: 'TIMESTAMP WITH TIME ZONE'
               },
               nameLength: { max: 63 }
            }
         }
      },
      // CREATE INDEX ... WHERE
      { minVersion: '5.0', customizations: { partialIndexes: true } }
   ]
};
