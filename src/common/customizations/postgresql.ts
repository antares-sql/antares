import postgresqlTypes from '../data-types/postgresql';
import { Customizations } from '../interfaces/customizations';
import { DATA_FILE_TYPES } from '../libs/fileDatabases';
import { defaults } from './defaults';

export const customizations: Customizations = {
   ...defaults,
   // Defaults
   defaultPort: 5432,
   defaultUser: 'postgres',
   defaultDatabase: 'postgres',
   minSupportedVersion: '11',
   dataTypes: postgresqlTypes,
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
   database: true,
   sslConnection: true,
   sshConnection: true,
   cancelQueries: true,
   // Tools
   processesList: true,
   usersManagement: true,
   // Structure
   schemas: true,
   tables: true,
   views: true,
   materializedViews: true,
   triggers: true,
   triggerFunctions: true,
   routines: true,
   functions: true,
   userTypes: true,
   // Misc
   elementsWrapper: '"',
   stringsWrapper: '\'',
   currentDefaults: {
      'TIMESTAMP WITHOUT TIME ZONE': 'CURRENT_TIMESTAMP',
      'TIMESTAMP WITH TIME ZONE': 'CURRENT_TIMESTAMP',
      DATE: 'CURRENT_DATE',
      'TIME WITHOUT TIME ZONE': 'CURRENT_TIME',
      'TIME WITH TIME ZONE': 'CURRENT_TIME'
   },
   blobLiteral: 'decode(\'{hex}\', \'hex\')',
   tableAdd: true,
   dataImport: DATA_FILE_TYPES,
   tableDuplicate: true,
   tableDdl: true,
   viewAdd: true,
   materializedViewAdd: true,
   triggerAdd: true,
   triggerFunctionAdd: true,
   routineAdd: true,
   functionAdd: true,
   userTypeAdd: true,
   schemaDrop: true,
   schemaExport: true,
   exportByChunks: true,
   schemaImport: true,
   databaseEdit: false,
   tableSettings: true,
   viewSettings: true,
   materializedViewSettings: true,
   triggerSettings: true,
   triggerFunctionSettings: true,
   routineSettings: true,
   functionSettings: true,
   indexes: true,
   partialIndexes: true,
   foreigns: true,
   nullable: true,
   comment: true,
   tableArray: true,
   procedureSql: '$procedure$\r\n\r\n$procedure$',
   procedureContext: true,
   procedureContextValues: ['IN', 'OUT', 'INOUT'],
   procedureLanguage: true,
   functionSql: '$function$\r\n\r\n$function$',
   triggerFunctionSql: '$function$\r\nBEGIN\r\n\r\nEND\r\n$function$',
   triggerFunctionlanguages: ['plpgsql'],
   functionContext: true,
   functionLanguage: true,
   triggerSql: 'EXECUTE PROCEDURE ',
   triggerStatementInCreation: true,
   triggerMultipleEvents: true,
   triggerTableInName: true,
   triggerOnlyRename: false,
   triggerEnableDisable: true,
   languages: ['sql', 'plpgsql', 'c', 'internal'],
   readOnlyMode: true,
   connectionString: true,
   connectionIcon: 'brand:postgresql',
   sqlDialect: 'postgresql',
   formatterLanguage: 'postgresql',
   procedureCall: 'CALL {name}({params})',
   functionCall: 'SELECT {name}({params})',
   versionOverrides: [
      // GENERATED ALWAYS AS (...) STORED; VIRTUAL (the default) from PostgreSQL 18
      { minVersion: '12', customizations: { generatedColumns: true, generatedStorages: ['STORED'] } },
      { minVersion: '18', customizations: { generatedStorages: ['VIRTUAL', 'STORED'] } }
   ]
};
