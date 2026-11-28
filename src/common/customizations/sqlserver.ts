import sqlserverTypes from '../data-types/sqlserver';
import { Customizations } from '../interfaces/customizations';
import { defaults } from './defaults';

/**
 * SQL Server: the connection opens one database, whose schemas are listed (like PostgreSQL).
 * Identifiers are quoted with double quotes, valid with QUOTED_IDENTIFIER ON (the driver default).
 */
export const customizations: Customizations = {
   ...defaults,
   // Defaults
   defaultPort: 1433,
   defaultUser: 'sa',
   defaultDatabase: 'master',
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
   // Tools
   processesList: true,
   // Structure
   schemas: true,
   tables: true,
   views: true,
   triggers: true,
   // Misc
   elementsWrapper: '"',
   stringsWrapper: '\'',
   tableAdd: true,
   tableSettings: true,
   tableDuplicate: true,
   tableDdl: true,
   tableCheck: true,
   tableRealCount: true,
   indexes: true,
   partialIndexes: true,
   foreigns: true,
   nullable: true,
   autoIncrement: true,
   comment: true,
   connectionIcon: 'brand:sqlserver',
   sqlDialect: 'sqlserver',
   formatterLanguage: 'transactsql',
   procedureCall: 'EXEC {name} {params}',
   functionCall: 'SELECT {name}({params})'
};
