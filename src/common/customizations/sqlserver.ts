import sqlserverTypes from '../data-types/sqlserver';
import { Customizations } from '../interfaces/customizations';
import { DATA_FILE_TYPES } from '../libs/fileDatabases';
import { defaults } from './defaults';

/**
 * SQL Server: the connection opens one database, whose schemas are listed (like PostgreSQL).
 * Identifiers are quoted with double quotes, valid with QUOTED_IDENTIFIER ON (the driver default).
 */
export const customizations: Customizations = {
   ...defaults,
   preview: true,
   // Defaults
   defaultPort: 1433,
   defaultUser: 'sa',
   defaultDatabase: 'master',
   // 2017: STRING_AGG, CREATE OR ALTER; also the oldest SQL Server with a Linux (docker) image
   minSupportedVersion: '14.0',
   minSupportedRelease: '2017',
   dataTypes: sqlserverTypes,
   indexTypes: [
      'PRIMARY',
      'INDEX',
      'UNIQUE'
   ],
   foreignActions: [
      'NO ACTION',
      'CASCADE',
      'SET NULL',
      'SET DEFAULT'
   ],
   // Core
   database: true,
   sslConnection: true,
   sshConnection: true,
   cancelQueries: true,
   singleConnectionMode: true,
   authTypes: ['sql', 'ntlm', 'entra-default', 'entra-service-principal'],
   // Tools
   databaseAdd: true,
   processesList: true,
   usersManagement: true,
   // Structure
   schemas: true,
   tables: true,
   views: true,
   triggers: true,
   schemaExport: true,
   exportSchemaCreation: true,
   exportTargetSchema: true,
   defaultSchema: 'dbo',
   schemaImport: true,
   schemaCompare: true,
   schemaMigration: true,
   copyTo: ['mssql'],
   conversion: {
      types: {
         smallint: 'SMALLINT',
         real: 'REAL',
         char: { type: 'NCHAR', maxLength: 4000 },
         binary: { type: 'VARBINARY({length})', maxLength: 8000 },
         longText: 'NVARCHAR(MAX)',
         decimal: { type: 'DECIMAL', maxPrecision: 38, maxScale: 38 },
         timestamptz: 'DATETIMEOFFSET'
      },
      fraction: 7,
      indexLength: 450, // 900 bytes of a primary key
      nameLength: { max: 128 },
      sameNameIgnoringCase: true,
      indexNamesByTable: true,
      singleNullInUnique: true,
      singleCascadePath: true,
      autoIncrement: 'one',
      comments: true
   },
   // Misc
   elementsWrapper: '"',
   currentDefaults: {
      DATE: 'CURRENT_TIMESTAMP',
      TIME: 'CURRENT_TIMESTAMP',
      DATETIME: 'CURRENT_TIMESTAMP',
      DATETIME2: 'CURRENT_TIMESTAMP',
      SMALLDATETIME: 'CURRENT_TIMESTAMP',
      DATETIMEOFFSET: 'CURRENT_TIMESTAMP'
   },
   tableAdd: true,
   dataImport: DATA_FILE_TYPES,
   parquetExport: true,
   explain: true,
   explainAnalyze: true,
   importTypes: {
      integer: 'INT',
      bigint: 'BIGINT',
      double: 'FLOAT',
      decimal: { type: 'DECIMAL', maxPrecision: 38 },
      text: { type: 'NVARCHAR', maxLength: 4000, long: 'NVARCHAR(MAX)' },
      boolean: { type: 'BIT' },
      date: 'DATE',
      time: 'TIME',
      timestamp: 'DATETIME2',
      timestamptz: 'DATETIMEOFFSET',
      uuid: 'UNIQUEIDENTIFIER',
      blob: 'VARBINARY(MAX)',
      json: 'NVARCHAR(MAX)'
   },
   tableSettings: true,
   tableDuplicate: true,
   tableDdl: true,
   tableCheck: true,
   generatedColumns: true,
   // PERSISTED computed columns
   generatedStorages: ['VIRTUAL', 'STORED'],
   tableRealCount: true,
   indexes: true,
   partialIndexes: true,
   foreigns: true,
   nullable: true,
   autoIncrement: true,
   comment: true,
   collation: true,
   viewAdd: true,
   viewSettings: true,
   triggerAdd: true,
   triggerSettings: true,
   triggerMultipleEvents: true,
   triggerEnableDisable: true,
   triggerActivations: ['AFTER', 'INSTEAD OF'],
   triggerSql: 'BEGIN\r\n   SET NOCOUNT ON;\r\n\r\nEND',
   routines: true,
   functions: true,
   routineAdd: true,
   functionAdd: true,
   routineSettings: true,
   functionSettings: true,
   procedureContext: true,
   procedureContextValues: ['IN', 'OUT'],
   procedureSql: 'BEGIN\r\n   SET NOCOUNT ON;\r\n\r\nEND',
   functionSql: 'BEGIN\r\n   RETURN NULL;\r\nEND',
   parametersLength: true,
   parametersDefault: true,
   namedArguments: false,
   omittedArgument: 'DEFAULT',
   routineSecurity: false,
   // Table-valued functions: RETURN (SELECT ...) or @table TABLE (...) AS BEGIN ... END
   functionReturns: ['TABLE'],
   connectionIcon: 'brand:sqlserver',
   sqlDialect: 'sqlserver',
   formatterLanguage: 'transactsql',
   outputArguments: 'declaredVariables',
   procedureCall: 'EXEC [{schema}].[{name}] {params}',
   // Scalar functions are called with their schema
   functionCall: 'SELECT [{schema}].[{name}]({params})',
   tableFunctionCall: 'SELECT * FROM [{schema}].[{name}]({params})'
};
