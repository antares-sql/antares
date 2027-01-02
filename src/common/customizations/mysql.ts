import mariaTypes from '../data-types/mariadb';
import mysqlTypes from '../data-types/mysql';
import { Customizations } from '../interfaces/customizations';
import { DATA_FILE_TYPES } from '../libs/fileDatabases';
import { defaults } from './defaults';

const currentTimestamps = {
   DATETIME: 'CURRENT_TIMESTAMP{precision}',
   TIMESTAMP: 'CURRENT_TIMESTAMP{precision}'
};

/** Types that don't accept CURRENT_TIMESTAMP need an expression default: MySQL 8.0.13, MariaDB 10.2 */
const currentExpressions = {
   ...currentTimestamps,
   DATE: '(CURRENT_DATE)',
   TIME: '(CURRENT_TIME)',
   YEAR: '(YEAR(CURRENT_DATE))'
};

export const customizations: Customizations = {
   ...defaults,
   // Defaults
   defaultPort: 3306,
   defaultUser: 'root',
   defaultDatabase: null,
   minSupportedVersion: '5.7',
   dataTypes: mysqlTypes,
   operators: ['=', '!=', '>', '<', '>=', '<=', 'IN', 'NOT IN', 'LIKE', 'NOT LIKE', 'RLIKE', 'NOT RLIKE', 'BETWEEN', 'IS NULL', 'IS NOT NULL'],
   indexTypes: [
      'PRIMARY',
      'INDEX',
      'UNIQUE',
      'FULLTEXT'
   ],
   foreignActions: [
      'RESTRICT',
      'CASCADE',
      'SET NULL',
      'NO ACTION'
   ],
   // Core
   connectionSchema: true,
   collations: true,
   engines: true,
   sslConnection: true,
   sslHostNameOption: true,
   sshConnection: true,
   socketConnection: 'file',
   cancelQueries: true,
   singleConnectionMode: true,
   showTableSizeOption: true,
   // Tools
   processesList: true,
   usersManagement: true,
   // Structure
   schemas: true,
   tables: true,
   views: true,
   triggers: true,
   routines: true,
   functions: true,
   schedulers: true,
   // Settings
   elementsWrapper: '`',
   backslashEscapes: true,
   tableAdd: true,
   dataImport: DATA_FILE_TYPES,
   parquetExport: true,
   explain: true,
   importTypes: {
      integer: 'INT',
      bigint: 'BIGINT',
      double: 'DOUBLE',
      decimal: { type: 'DECIMAL', maxPrecision: 65 },
      // Longer texts: TEXT types don't count in the 65,535 bytes of a row
      text: { type: 'VARCHAR', maxLength: 1000, long: 'LONGTEXT' },
      boolean: { type: 'TINYINT', length: 1 },
      date: 'DATE',
      time: 'TIME',
      timestamp: 'DATETIME',
      timestamptz: 'DATETIME',
      blob: 'LONGBLOB',
      json: 'JSON'
   },
   tableTruncateDisableFKCheck: true,
   tableDuplicate: true,
   tableDdl: true,
   tableCheck: true,
   generatedColumns: true,
   generatedStorages: ['VIRTUAL', 'STORED'],
   viewAdd: true,
   triggerAdd: true,
   routineAdd: true,
   functionAdd: true,
   schedulerAdd: true,
   schemaEdit: true,
   schemaDrop: true,
   schemaExport: true,
   exportSchemaCreation: true,
   exportByChunks: true,
   nestedJsonExport: true,
   exportCompatibility: true,
   schemaImport: true,
   schemaCompare: true,
   schemaMigration: true,
   copyTo: ['mysql', 'maria'],
   conversion: {
      types: {
         smallint: 'SMALLINT',
         real: 'FLOAT',
         char: { type: 'CHAR', maxLength: 255 },
         binary: { type: 'VARBINARY({length})', maxLength: 1000 },
         longText: 'LONGTEXT',
         decimal: { type: 'DECIMAL', maxPrecision: 65, maxScale: 30 },
         json: 'JSON'
      },
      fraction: 6,
      explicitFraction: true,
      indexLength: 768, // 3,072 bytes in utf8mb4
      rowLength: 60000,
      nameLength: { max: 64 },
      sameNameIgnoringCase: true, // Tables on Windows and macOS, columns and indexes everywhere
      indexNamesByTable: true,
      autoIncrement: 'key',
      comments: true
   },
   tableSettings: true,
   viewSettings: true,
   triggerSettings: true,
   routineSettings: true,
   functionSettings: true,
   schedulerSettings: true,
   indexes: true,
   foreigns: true,
   sortableFields: true,
   unsigned: true,
   nullable: true,
   zerofill: true,
   autoIncrement: true,
   comment: true,
   collation: true,
   definer: true,
   onUpdate: true,
   currentDefaults: currentTimestamps,
   viewAlgorithm: true,
   viewSqlSecurity: true,
   viewUpdateOption: true,
   procedureDeterministic: true,
   procedureDataAccess: true,
   procedureSql: 'BEGIN\r\n\r\nEND',
   procedureContext: true,
   procedureContextValues: ['IN', 'OUT', 'INOUT'],
   triggerSql: 'BEGIN\r\n\r\nEND',
   functionDeterministic: true,
   functionDataAccess: true,
   functionSql: 'BEGIN\r\n\r\nEND',
   parametersLength: true,
   readOnlyMode: true,
   connectionIcon: 'brand:mysql',
   sqlDialect: 'mysql',
   formatterLanguage: 'mysql',
   outputArguments: 'sessionVariables',
   procedureCall: 'CALL `{name}`({params})',
   functionCall: 'SELECT `{name}` ({params})',
   versionOverrides: [
      // CHECK constraints are parsed and ignored before 8.0.16
      { maxVersion: '8.0.16', customizations: { tableCheck: false } },
      { minVersion: '8.0.13', customizations: { currentDefaults: currentExpressions } },
      // EXPLAIN ANALYZE
      { minVersion: '8.0.18', customizations: { explainAnalyze: true } }
   ]
};

export const mariaCustomizations: Customizations = {
   ...customizations,
   connectionIcon: 'brand:mariadb',
   sqlDialect: 'mariadb',
   formatterLanguage: 'mariadb',
   // ANALYZE FORMAT=JSON (10.1)
   explainAnalyze: true,
   minSupportedVersion: '10.3',
   dataTypes: mariaTypes,
   currentDefaults: currentExpressions,
   // CHECK constraints exist since 10.2.1: the MySQL overrides do not apply
   versionOverrides: []
};
