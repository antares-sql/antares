import * as antares from 'common/interfaces/antares';
import { AttachDatabaseParams, AttachedDatabase } from 'common/interfaces/attachedDatabases';
import { DataFileParams, DataFilePreview, TableFromFileParams } from 'common/interfaces/dataFiles';
import { DataSummary } from 'common/interfaces/dataSummary';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { LoadExtensionParams, SavedExtension, ServerExtension } from 'common/interfaces/extensions';

import { QueryBuilder, QueryExecutor } from './QueryBuilder';
import { Clause, QueryDialect } from './QueryDialect';

/*
 * Typed contract of a database client.
 *
 * `DatabaseClient` is what every engine implements. Optional features are separate capability
 * interfaces: callers check them with `hasCapability()` / `requireCapability()` instead of relying
 * on methods that throw "not implemented".
 *
 * Return types are `Promise<unknown>` where engines still return different shapes:
 * they get narrowed as the clients are split up (see refactor plan).
 */

export interface TableRef { schema: string; table: string }

export interface DatabaseClient extends QueryExecutor {
   /** Engine code */
   readonly _client: antares.ClientCode;
   readonly dialect: QueryDialect;
   /** The user opened the connection to read only: the app writes nothing with it */
   readonly isReadOnly: boolean;

   // Connection
   connect (): Promise<void>;
   destroy (): void | Promise<void>;
   ping (): Promise<unknown>;
   use (schema?: string): unknown;

   // Query
   query (): QueryBuilder;
   schema (schema: string): QueryBuilder;
   select (...args: Clause[]): QueryBuilder;
   from (table: string): QueryBuilder;
   into (table: string): QueryBuilder;
   delete (table: string): QueryBuilder;
   where (...args: Clause[]): QueryBuilder;
   update (...args: Clause[]): QueryBuilder;
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   insert (rows: Record<string, any>[]): QueryBuilder;
   raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams): Promise<T>;

   // Transactions of query tabs (autocommit off)
   commitTab (tabUid: string): Promise<void>;
   rollbackTab (tabUid: string): Promise<void>;
   destroyConnectionToCommit (tabUid: string): void | Promise<void>;
   hasOpenTransaction (tabUid: string): boolean;
   /** Whether the connection of the tab, if it has one, is in a transaction */
   isTabInTransaction (tabUid: string): Promise<boolean>;

   // Server
   getVersion (): Promise<antares.ServerVersion>;
   /** Server of the connection, read on connect: undefined if it could not be read */
   readonly serverVersion: antares.ServerVersion | undefined;
   loadServerVersion (): Promise<antares.ServerVersion>;
   isServerVersionInRange (range: { minVersion?: string; maxVersion?: string }): boolean;
   getProcesses (): Promise<unknown>;
   killProcess (id?: number): Promise<unknown>;
   getEngines (): Promise<unknown>;
   /** Server settings for the Variables tool (read only) */
   getVariables (): Promise<antares.ServerVariablesResult>;
   /** Default collation of new schemas, tables and columns: null where the engine has none to offer */
   getDefaultCollation (): Promise<string | null>;
   getCollations (): unknown;
   getUsers (): Promise<unknown>;
   getTypeInfo (type: string): antares.TypeInformations;

   // Structure
   getStructure (schemas: Set<string>): Promise<unknown>;
   getTableColumns (params: TableRef): Promise<unknown>;
   getTableApproximateCount (params: TableRef): Promise<number>;
   getTableOptions (params: TableRef): Promise<unknown>;
   getTableIndexes (params: TableRef): Promise<unknown>;
   getKeyUsage (params: TableRef): Promise<unknown>;

   // Tables
   createTable (params: antares.CreateTableParams): Promise<unknown>;
   alterTable (params: antares.AlterTableParams): Promise<unknown>;
   duplicateTable (params: TableRef): Promise<unknown>;
   truncateTable (params: TableRef & { force?: boolean }): Promise<unknown>;
   dropTable (params: TableRef): Promise<unknown>;

   // Views
   getViewInformations (params: { schema: string; view: string }): Promise<unknown>;
   createView (params: antares.CreateViewParams): Promise<unknown>;
   alterView (params: { view: antares.AlterViewParams }): Promise<unknown>;
   dropView (params: { schema: string; view: string }): Promise<unknown>;

   // Triggers
   getTriggerInformations (params: { schema: string; trigger: string }): Promise<unknown>;
   createTrigger (params: antares.CreateTriggerParams): Promise<unknown>;
   alterTrigger (params: { trigger: antares.AlterTriggerParams }): Promise<unknown>;
   dropTrigger (params: { schema: string; trigger: string }): Promise<unknown>;
}

// Capabilities. Names match the flags in common/customizations where one exists.

export interface SchemasCapability {
   createSchema (params: { name: string; collation?: string }): Promise<unknown>;
   alterSchema (params: { name: string; collation?: string }): Promise<unknown>;
   dropSchema (params: { database: string }): Promise<unknown>;
}

export interface DatabasesCapability {
   getDatabases (): unknown;
}

/** Engines whose connection opens one database of the server, with its schemas */
export interface DatabaseCreationCapability {
   createDatabase (params: { name: string }): Promise<unknown>;
}

export interface DatabaseCollationCapability {
   getDatabaseCollation (params: { database: string }): Promise<unknown>;
}

export interface DbConfigCapability {
   /** Driver connection config, passed to export/import workers */
   getDbConfig (): Promise<unknown>;
}

export interface CancelQueriesCapability {
   killTabQuery (tabUid: string): Promise<unknown>;
}

export interface TableCheckCapability {
   getTableChecks (params: TableRef): Promise<antares.TableCheck[] | false>;
}

export interface TableDdlCapability {
   getTableDll (params: TableRef): Promise<unknown>;
}

export interface MaterializedViewsCapability {
   getMaterializedViewInformations (params: { schema: string; view: string }): Promise<unknown>;
   createMaterializedView (params: antares.CreateViewParams): Promise<unknown>;
   alterMaterializedView (params: { view: antares.AlterViewParams }): Promise<unknown>;
   dropMaterializedView (params: { schema: string; view: string }): Promise<unknown>;
}

export interface TriggerToggleCapability {
   enableTrigger (params: { schema: string; trigger: string }): Promise<unknown>;
   disableTrigger (params: { schema: string; trigger: string }): Promise<unknown>;
}

export interface RoutinesCapability {
   getRoutineInformations (params: { schema: string; routine: string }): Promise<unknown>;
   createRoutine (params: antares.CreateRoutineParams): Promise<unknown>;
   alterRoutine (params: { routine: antares.AlterRoutineParams }): Promise<unknown>;
   dropRoutine (params: { schema?: string; routine: string; overload?: string }): Promise<unknown>;
}

export interface FunctionsCapability {
   getFunctionInformations (params: { schema: string; func: string; overload?: string }): Promise<unknown>;
   createFunction (params: antares.CreateFunctionParams): Promise<unknown>;
   alterFunction (params: { func: antares.AlterFunctionParams }): Promise<unknown>;
   dropFunction (params: { schema: string; func: string; overload?: string }): Promise<unknown>;
}

export interface TriggerFunctionsCapability {
   createTriggerFunction (params: antares.CreateFunctionParams): Promise<unknown>;
   alterTriggerFunction (params: { func: antares.AlterFunctionParams }): Promise<unknown>;
}

export interface SchedulersCapability {
   getEventInformations (params: { schema: string; scheduler: string }): Promise<unknown>;
   createEvent (params: antares.CreateEventParams): Promise<unknown>;
   alterEvent (params: { scheduler: antares.AlterEventParams }): Promise<unknown>;
   dropEvent (params: { schema: string; scheduler: string }): Promise<unknown>;
   enableEvent (params: { schema: string; scheduler: string }): Promise<unknown>;
   disableEvent (params: { schema: string; scheduler: string }): Promise<unknown>;
}

export interface UserTypesCapability {
   getUserTypeInformations (params: { schema: string; userType: string }): Promise<antares.UserTypeDetails>;
   createUserType (params: antares.UserTypeDetails): Promise<void>;
   alterUserType (params: antares.AlterUserTypeParams): Promise<void>;
   dropUserType (params: { schema: string; userType: string }): Promise<void>;
}

export interface SequencesCapability {
   getSequenceInformations (params: { schema: string; sequence: string }): Promise<antares.SequenceDetails>;
   createSequence (params: antares.SequenceDetails): Promise<void>;
   alterSequence (params: antares.AlterSequenceParams): Promise<void>;
   dropSequence (params: { schema: string; sequence: string }): Promise<void>;
}

export interface UsersCapability {
   getUsersManagementInfo (): Promise<antares.UsersManagementInfo>;
   getUsersList (): Promise<antares.UserAccount[]>;
   getUserDetails (user: antares.UserIdentity): Promise<antares.UserDetails>;
   createUser (params: antares.SaveUserParams): Promise<void>;
   alterUser (params: antares.SaveUserParams): Promise<void>;
   dropUser (user: antares.UserIdentity): Promise<void>;
}

export interface DataFilesCapability {
   /** Query with the content of a data file (also when it can't be read: the query tells why) */
   getDataFileQuery (params: DataFileParams): Promise<string>;
   previewDataFile (params: DataFileParams): Promise<DataFilePreview>;
   createTableFromFile (params: TableFromFileParams): Promise<unknown>;
}

export interface ParquetExportCapability {
   /** Writes the result of a query to a file, replacing it: returns the number of rows */
   exportParquet (params: { query: string; file: string } & antares.QueryParams): Promise<number>;
}

/** A column of rows read in blocks: name and type as the results show them */
export interface StreamedField {
   name: string;
   type: string;
   length?: number;
}

export interface RowsBatch {
   fields: StreamedField[];
   rows: unknown[][];
}

export interface StreamRowsCapability {
   /**
    * The rows of one query in blocks of at most 1,000, read while the caller writes them: values as raw() gives them.
    * At least one block, with the columns, also for an empty result. Leaving the loop early frees the connection.
    */
   streamRows (params: { query: string } & antares.QueryParams): AsyncGenerator<RowsBatch>;
}

export interface DataSummaryCapability {
   /** What each column of the result of a query contains */
   getDataSummary (params: { query: string } & antares.QueryParams): Promise<DataSummary>;
}

export interface AttachDatabasesCapability {
   getAttachedDatabases (): Promise<AttachedDatabase[]>;
   /** Adds another database to the connected one, to read only unless the engine has `editAttached`: the structure gets its schemas too */
   attachDatabase (params: AttachDatabaseParams): Promise<void>;
   detachDatabase (params: { name: string }): Promise<void>;
}

export interface ExtensionsCapability {
   getExtensions (): Promise<ServerExtension[]>;
   /** Loads an extension until the disconnection, and returns what it is */
   loadExtension (params: LoadExtensionParams): Promise<SavedExtension>;
}

export interface ExplainCapability {
   /** Plan of a query on the connection of its tab; with `analyze` the query runs */
   explainQuery (params: ExplainParams): Promise<QueryPlan>;
}

export interface IdentitySyncCapability {
   /**
    * Moves the counters that number the columns (sequences, identities) past their highest value, if behind: the
    * values written in them don't move it in every engine, and the next numbered row would take one of them.
    */
   syncIdentities (params: { schema: string; table: string; columns: string[] }): Promise<void>;
}

export interface TableTransactionsCapability {
   /** False when the storage of the table can't undo what was written (MyISAM): engines without it always can */
   hasTransactions (params: { schema: string; table: string }): Promise<boolean>;
}

export interface SchemaIdentityCapability {
   /**
    * Where a schema really is: the same text for two connections that reach the same one, even with other hosts, users
    * or paths. To never copy a schema on itself.
    */
   getSchemaIdentity (params: { schema: string }): Promise<string>;
}

export interface StrictWritesCapability {
   /**
    * From now on, on the connection of the tab, a value that doesn't fit its column is an error: some servers write it
    * cut or changed, with just a warning. The engines without it never do.
    */
   useStrictWrites (tabUid: string): Promise<void>;
}

export interface Capabilities {
   schemas: SchemasCapability;
   databases: DatabasesCapability;
   databaseCreation: DatabaseCreationCapability;
   databaseCollation: DatabaseCollationCapability;
   dbConfig: DbConfigCapability;
   cancelQueries: CancelQueriesCapability;
   tableCheck: TableCheckCapability;
   tableDdl: TableDdlCapability;
   materializedViews: MaterializedViewsCapability;
   triggerToggle: TriggerToggleCapability;
   routines: RoutinesCapability;
   functions: FunctionsCapability;
   triggerFunctions: TriggerFunctionsCapability;
   schedulers: SchedulersCapability;
   users: UsersCapability;
   userTypes: UserTypesCapability;
   sequences: SequencesCapability;
   dataFiles: DataFilesCapability;
   parquetExport: ParquetExportCapability;
   streamRows: StreamRowsCapability;
   dataSummary: DataSummaryCapability;
   attachDatabases: AttachDatabasesCapability;
   extensions: ExtensionsCapability;
   explain: ExplainCapability;
   identitySync: IdentitySyncCapability;
   tableTransactions: TableTransactionsCapability;
   strictWrites: StrictWritesCapability;
   schemaIdentity: SchemaIdentityCapability;
}

export type Capability = keyof Capabilities;

/** Methods that make up each capability: a client has the capability when it implements all of them */
export const capabilityMethods: { [K in Capability]: (keyof Capabilities[K])[] } = {
   schemas: ['createSchema', 'alterSchema', 'dropSchema'],
   databases: ['getDatabases'],
   databaseCreation: ['createDatabase'],
   databaseCollation: ['getDatabaseCollation'],
   dbConfig: ['getDbConfig'],
   cancelQueries: ['killTabQuery'],
   tableCheck: ['getTableChecks'],
   tableDdl: ['getTableDll'],
   materializedViews: ['getMaterializedViewInformations', 'createMaterializedView', 'alterMaterializedView', 'dropMaterializedView'],
   triggerToggle: ['enableTrigger', 'disableTrigger'],
   routines: ['getRoutineInformations', 'createRoutine', 'alterRoutine', 'dropRoutine'],
   functions: ['getFunctionInformations', 'createFunction', 'alterFunction', 'dropFunction'],
   triggerFunctions: ['createTriggerFunction', 'alterTriggerFunction'],
   schedulers: ['getEventInformations', 'createEvent', 'alterEvent', 'dropEvent', 'enableEvent', 'disableEvent'],
   users: ['getUsersManagementInfo', 'getUsersList', 'getUserDetails', 'createUser', 'alterUser', 'dropUser'],
   userTypes: ['getUserTypeInformations', 'createUserType', 'alterUserType', 'dropUserType'],
   sequences: ['getSequenceInformations', 'createSequence', 'alterSequence', 'dropSequence'],
   dataFiles: ['getDataFileQuery', 'previewDataFile', 'createTableFromFile'],
   parquetExport: ['exportParquet'],
   streamRows: ['streamRows'],
   dataSummary: ['getDataSummary'],
   attachDatabases: ['getAttachedDatabases', 'attachDatabase', 'detachDatabase'],
   extensions: ['getExtensions', 'loadExtension'],
   explain: ['explainQuery'],
   identitySync: ['syncIdentities'],
   tableTransactions: ['hasTransactions'],
   strictWrites: ['useStrictWrites'],
   schemaIdentity: ['getSchemaIdentity']
};

/** Whether what is written into a table can be undone: true for the engines that don't say otherwise */
export async function tableHasTransactions (client: DatabaseClient, params: { schema: string; table: string }) {
   return hasCapability(client, 'tableTransactions') ? await client.hasTransactions(params) : true;
}

export function hasCapability<K extends Capability> (client: DatabaseClient, capability: K): client is DatabaseClient & Capabilities[K] {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   return capabilityMethods[capability].every(method => typeof (client as any)[method] === 'function');
}

export class UnsupportedCapabilityError extends Error {
   constructor (client: antares.ClientCode, capability: Capability) {
      super(`"${capability}" is not supported by ${client}`);
      this.name = 'UnsupportedCapabilityError';
   }
}

/** Returns the client typed with the capability, or throws UnsupportedCapabilityError */
export function requireCapability<K extends Capability> (client: DatabaseClient, capability: K): DatabaseClient & Capabilities[K] {
   if (!hasCapability(client, capability))
      throw new UnsupportedCapabilityError(client._client, capability);
   return client;
}
