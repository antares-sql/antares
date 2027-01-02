import { ClientCode, TypesGroup } from './antares';
import { TableFilterOperator } from './tableApis';

/** Types of an engine for the columns of a table created from a file, by kind of value read by DuckDB */
export interface ImportTypes {
   integer: string;
   bigint: string;
   double: string;
   decimal: { type: string; maxPrecision: number };
   /** `maxLength` null: texts without a length; longer than `maxLength`: the `long` type */
   text: { type: string; maxLength: number | null; long: string };
   boolean: { type: string; length?: number };
   date: string;
   time: string;
   timestamp: string;
   timestamptz: string;
   /** Missing: a text */
   uuid?: string;
   blob: string;
   /** Nested values (lists, structs), imported as JSON text; null keeps the type read by DuckDB */
   json: string | null;
}

/** How the tables of other engines become tables of this one (common/libs/conversion) */
export interface ConversionRules {
   /** Types `importTypes` doesn't have, or that need more here */
   types: {
      smallint: string;
      /** Floats of 4 bytes */
      real: string;
      /** Texts with a fixed length. Missing: a variable one */
      char?: { type: string; maxLength: number };
      /** Binaries with a length, `{length}` in the type. Missing: the type of files, that has none */
      binary?: { type: string; maxLength: number };
      longText: string;
      /** Exact decimals. A number with more digits becomes a text */
      decimal: { type: string; maxPrecision: number; maxScale: number };
      /** Missing: a text */
      json?: string;
      /** Missing: the time in UTC, without its zone */
      timestamptz?: string;
   };
   /** Digits kept of the fractions of a second */
   fraction: number;
   /** Dates without the digits of their fractions in the type have none (MySQL) */
   explicitFraction?: boolean;
   /** Characters of the texts in an index, all together: longer ones can't be indexed */
   indexLength?: number;
   /** The limit is on the values, a text without a length can be indexed too */
   indexesLongTexts?: boolean;
   /** Bytes of the texts in a row: over them the longest ones become long texts, stored apart */
   rowLength?: number;
   /** Longest name of tables, columns, indexes and constraints. In `bytes` instead of characters */
   nameLength?: { max: number; bytes?: boolean };
   /** Names that differ only in their case are the same name */
   sameNameIgnoringCase?: boolean;
   /** Two tables can have an index with the same name */
   indexNamesByTable?: boolean;
   /** Two tables can have a constraint with the same name */
   constraintNamesByTable?: boolean;
   /** Foreign keys can't be added to a table: they are part of its creation */
   inlineForeignKeys?: boolean;
   /** Rows are checked as they are written: a table comes after the ones it refers to, and a cycle is not possible */
   orderedForeignKeys?: boolean;
   /** A unique index accepts only one NULL: it leaves them out with a WHERE */
   singleNullInUnique?: boolean;
   /** A table can't be reached by a cascade in two ways */
   singleCascadePath?: boolean;
   /** Which columns the database can number: the only one of the primary key, one that is first in a key, one for each table, any */
   autoIncrement: 'primaryKey' | 'key' | 'one' | 'any';
   /** NaN and infinity in floats */
   nonFinite?: boolean;
   /** Tables and columns have comments */
   comments: boolean;
}

export interface Customizations {
   // Defaults
   defaultPort?: number;
   defaultUser?: string;
   defaultDatabase?: string;
   dataTypes?: TypesGroup[];
   indexTypes?: string[];
   foreignActions?: string[];
   operators?: TableFilterOperator[];
   /** Default connection icon (Antares icon name, see renderer/libs/icons), used when the user picks none */
   connectionIcon?: string;
   /** Oldest supported server version: connecting to an older one shows a warning */
   minSupportedVersion?: string;
   /** Name users know it by, where it's not the number */
   minSupportedRelease?: string;
   // Core
   database?: boolean;
   collations?: boolean;
   engines?: boolean;
   connectionSchema?: boolean;
   sslConnection?: boolean;
   /** The check of the host name of the certificate can be turned off by itself */
   sslHostNameOption?: boolean;
   sshConnection?: boolean;
   /** The host can be a local socket: the path of its file, or the folder where the port names it (PostgreSQL) */
   socketConnection?: false | 'file' | 'folder';
   fileConnection?: boolean;
   /** New database files can be created from the connection panels: extensions offered, the first is the default */
   newDatabaseFile?: string[];
   /** A connection can have its database in memory, without a file */
   memoryDatabase?: boolean;
   /** Extensions of the data files (CSV, Parquet...) the engine can query in place and create tables from */
   dataFiles?: string[];
   /** Extensions of the data files whose rows can be imported into a table (read by DuckDB in the main process) */
   dataImport?: string[];
   /** Types of the columns of a table created from a file (common/libs/importTypes.ts), with `dataImport` */
   importTypes?: ImportTypes;
   /** The engine writes tables and query results to Parquet files */
   parquetExport?: boolean;
   /** Summary of the columns of tables and query results: minimum, maximum, average, distinct values, nulls... */
   dataSummary?: boolean;
   /** Plan of a query, as a tree (common/interfaces/explain.ts) */
   explain?: boolean;
   /** The plan with the real rows and timings: the query runs */
   explainAnalyze?: boolean;
   /** Clients whose databases can be attached to the connected one, to query them together */
   attachDatabases?: ClientCode[];
   /** The attached databases can be changed as the connected one, otherwise they are read-only */
   editAttached?: boolean;
   /** Extensions of the engine loaded for a connection, every time it connects */
   extensions?: boolean;
   /** Recent engine support: "(Preview)" next to its name in the connection panels */
   preview?: boolean;
   cancelQueries?: boolean;
   /** A query interrupted inside a transaction aborts it (PostgreSQL, DuckDB): only a rollback lets the tab go on */
   cancelAbortsTransaction?: boolean;
   singleConnectionMode?: boolean;
   /** Per-connection option to load table sizes in the structure */
   showTableSizeOption?: boolean;
   // Tools
   /** New databases on the server (the connection opens one of them) */
   databaseAdd?: boolean;
   processesList?: boolean;
   usersManagement?: boolean;
   variables?: boolean;
   // Structure
   schemas?: boolean;
   tables?: boolean;
   views?: boolean;
   materializedViews?: boolean;
   triggers?: boolean;
   triggerFunctions?: boolean;
   routines?: boolean;
   functions?: boolean;
   schedulers?: boolean;
   userTypes?: boolean;
   sequences?: boolean;
   // Misc
   elementsWrapper: string;
   /** Backslash is an escape character in the texts. How values are written is in common/libs/sqlLiterals.ts */
   backslashEscapes?: boolean;
   tableAdd?: boolean;
   /** Temporary tables that belong to the schema, where only the rows are temporary */
   temporaryTables?: boolean;
   tableSettings?: boolean;
   tableDuplicate?: boolean;
   tableArray?: boolean;
   tableRealCount?: boolean;
   tableTruncateDisableFKCheck?: boolean;
   tableCheck?: boolean;
   tableDdl?: boolean;
   viewAdd?: boolean;
   viewSettings?: boolean;
   materializedViewAdd?: boolean;
   materializedViewSettings?: boolean;
   triggerAdd?: boolean;
   triggerFunctionAdd?: boolean;
   routineAdd?: boolean;
   functionAdd?: boolean;
   schedulerAdd?: boolean;
   userTypeAdd?: boolean;
   sequenceAdd?: boolean;
   databaseEdit?: boolean;
   schemaEdit?: boolean;
   schemaDrop?: boolean;
   schemaExport?: boolean;
   exportByChunks?: boolean;
   /** The JSON columns are nested in the rows exported as JSON and PHP: elsewhere they are texts, as the engine has them */
   nestedJsonExport?: boolean;
   /** The dates are texts, kept as they are written: with the T, an offset, or a time in a DATE */
   datesAsText?: boolean;
   /** Schema export can write a dump for other server versions (option compatibility) */
   exportCompatibility?: boolean;
   /** The dump can create its schema (option includeSchema) */
   exportSchemaCreation?: boolean;
   /** The dump has the name of its schema, that can be another one (option targetSchema): the import can't change it */
   exportTargetSchema?: boolean;
   /** Schema proposed for the tables of another engine, where every database has one */
   defaultSchema?: string;
   schemaImport?: boolean;
   /** Its schemas can be compared with each other (`SnapshotReader`) */
   schemaCompare?: boolean;
   /** A script can make a schema equal to another one (`MigrationWriter`). With `schemaCompare` */
   schemaMigration?: boolean;
   /** Clients a schema can be copied to as it is, on another connection */
   copyTo?: ClientCode[];
   /** Schemas of the other engines can be copied to this one, converted. With `importTypes` */
   conversion?: ConversionRules;
   triggerSettings?: boolean;
   triggerFunctionSettings?: boolean;
   routineSettings?: boolean;
   functionSettings?: boolean;
   schedulerSettings?: boolean;
   indexes?: boolean;
   /** Indexes with a WHERE clause (partial indexes) */
   partialIndexes?: boolean;
   /** Generated (computed) columns in the table designer */
   generatedColumns?: boolean;
   /** Storages of generated columns, the default first */
   generatedStorages?: ('VIRTUAL' | 'STORED')[];
   foreigns?: boolean;
   sortableFields?: boolean;
   unsigned?: boolean;
   nullable?: boolean;
   nullablePrimary?: boolean;
   zerofill?: boolean;
   autoIncrement?: boolean;
   comment?: boolean;
   collation?: boolean;
   definer?: boolean;
   onUpdate?: boolean;
   /**
    * Default expressions that set the current date/time, by column type, suggested by the column default modal.
    * `{precision}` becomes the precision of the column, e.g. `(3)`, where the server wants it repeated
    */
   currentDefaults?: Record<string, string>;
   viewAlgorithm?: boolean;
   viewSqlSecurity?: boolean;
   /** SQL SECURITY (definer/invoker) of procedures and functions */
   routineSecurity?: boolean;
   /** Its values, the first is the one of a new routine. Empty: not declared, the default of the database is used */
   routineSecurityValues?: string[];
   viewUpdateOption?: boolean;
   procedureDeterministic?: boolean;
   procedureDataAccess?: boolean;
   procedureSql?: string;
   procedureContext?: boolean;
   procedureContextValues?: string[];
   procedureLanguage?: boolean;
   functionDeterministic?: boolean;
   functionDataAccess?: boolean;
   functionSql?: string;
   /** What the engine calls its functions, for the labels of the app */
   functionTerm?: 'function' | 'macro';
   /** Parameters and kind of result are written in the editor, with the body */
   functionHeaderInSql?: boolean;
   functionContext?: boolean;
   functionLanguage?: boolean;
   triggerSql?: string;
   triggerStatementInCreation?: boolean;
   triggerMultipleEvents?: boolean;
   triggerTableInName?: boolean;
   triggerUpdateColumns?: boolean;
   triggerOnlyRename?: boolean;
   triggerEnableDisable?: boolean;
   /** Trigger timings offered by the trigger tabs, the first is the default */
   triggerActivations?: string[];
   /** Return values of functions offered besides the data types (e.g. VOID, TABLE) */
   functionReturns?: string[];
   triggerFunctionSql?: string;
   triggerFunctionlanguages?: string[];
   parametersLength?: boolean;
   /** The parameters of routines and functions can have a default value, edited in the parameters window */
   parametersDefault?: boolean;
   /** The arguments of a call can be passed by name (a := 1), after one that was left out */
   namedArguments?: boolean;
   /** Keyword written in a call for an argument that was left out and has a default value, also for the last ones */
   omittedArgument?: string;
   /**
    * What a procedure takes for its output parameters: the value of INOUT and NULL for OUT, returned as a row
    * (`values`), or variables to select after the call, of the session or declared with their type
    */
   outputArguments?: 'values' | 'sessionVariables' | 'declaredVariables';
   languages?: string[];
   readOnlyMode?: boolean;
   /** Authentication methods offered by the connection panel (common/libs/connectionAuth.ts), the first is the default */
   authTypes?: string[];
   /** Connection string field in the connection panel */
   connectionString?: boolean;
   // Editor
   /** SQL dialect of the query editor (highlighting and autocompletion), see renderer/libs/editor/sql/dialects.ts */
   sqlDialect?: 'mysql' | 'mariadb' | 'postgresql' | 'sqlite' | 'firebird' | 'sqlserver' | 'duckdb' | 'sql';
   /** sql-formatter language used by "format query" */
   formatterLanguage?: 'mysql' | 'mariadb' | 'postgresql' | 'transactsql' | 'duckdb' | 'sql';
   /** SQL to run a stored procedure: {schema}, {name} and {params} placeholders, or {arguments} for the parentheses too where there can't be empty ones */
   procedureCall?: string;
   /** SQL to call a function: {schema}, {name} and {params} placeholders */
   functionCall?: string;
   /** SQL to call a function that returns a table, if it's not the same: {schema}, {name} and {params} placeholders */
   tableFunctionCall?: string;
   // Versions
   /**
    * Customizations that apply only to a range of server versions, applied in order over
    * the base ones (see common/customizations/resolve.ts)
    */
   versionOverrides?: {
      /** Inclusive */
      minVersion?: string;
      /** Exclusive */
      maxVersion?: string;
      customizations: Partial<Omit<Customizations, 'versionOverrides'>>;
   }[];
}
