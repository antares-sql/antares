import SSHConfig from '@fabio286/ssh2-promise/lib/sshConfig';
import * as mysql from 'mysql2/promise';
import * as pg from 'pg';
import { AiConnectionPolicy } from 'src/common/interfaces/ai';
import { AttachedSource } from 'src/common/interfaces/attachedDatabases';
import { SavedExtension } from 'src/common/interfaces/extensions';
import { FavoriteTable } from 'src/common/interfaces/favorites';
import { BaseExporter } from 'src/main/libs/exporters/BaseExporter';
import { BaseImporter } from 'src/main/libs/importers/BaseImporter';

export type ClientCode = 'mysql' | 'maria' | 'pg' | 'sqlite' | 'firebird' | 'mssql' | 'duckdb'
export type Exporter = BaseExporter
export type Importer = BaseImporter

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface IpcResponse<T = any> {
   status: 'success' | 'error' | 'abort';
   response?: T;
}

/** Host key of an SSH server the user is asked to trust (first connection, or a key that changed) */
export interface SshHostKeyInfo {
   host: string;
   port: number;
   /** e.g. ssh-ed25519 */
   keyType: string;
   /** SHA256:<base64>, as OpenSSH prints it */
   fingerprint: string;
   /** Fingerprint trusted before, when the server now shows a different key */
   previous: string | null;
}

/** What the SSH host of a connection resolves to with ~/.ssh/config (`ssh-config-preview`) */
export interface SshHostPreview {
   /** user@host:port */
   target: string;
   user: string;
   port: number;
   /** Jump hosts, first one first */
   jumps: string[];
   /** Key files found, in the order they are tried */
   keyFiles: string[];
   agent: boolean;
   /** Start of the ProxyCommand the connection runs through (`aws ssm start-session`), null without one */
   proxyCommand: string | null;
}

/** Main → renderer (`ssh-host-key-request`): the renderer answers with `ssh-host-key-response` */
export interface SshHostKeyRequest extends SshHostKeyInfo {
   requestId: string;
}

/**
 * Pasameters needed to create a new Antares connection to a database
 */
export interface ClientParams {
   client: ClientCode;
   uid?: string;
   params:
      mysql.ConnectionOptions & {schema: string; ssl?: mysql.SslOptions; ssh?: SSHConfig; readonly: boolean}
      | pg.ClientConfig & {schema: string; ssl?: mysql.SslOptions; ssh?: SSHConfig; readonly: boolean}
      | { databasePath: string; readonly: boolean; memoryId?: string };
   poolSize?: number;
   logger?: () => void;
   querySplitter?: (sql: string, clieng?: string) => string[];
}

/**
 * Paramenets insered by user in connection mask
 */
export interface ConnectionParams {
   uid: string;
   name?: string;
   client: ClientCode;
   host: string;
   database?: string;
   schema?: string;
   databasePath?: string;
   port: number;
   user: string;
   password: string;
   /** Authentication method (customizations.authTypes), missing = user and password */
   authType?: string;
   /** Windows domain (NTLM authentication) */
   domain?: string;
   /** Microsoft Entra tenant (service principal authentication) */
   tenantId?: string;
   ask: boolean;
   readonly: boolean;
   singleConnectionMode: boolean;
   /** Loads table sizes in the structure (MySQL/MariaDB, slower on schemas with many tables) */
   showTableSize?: boolean;
   ssl: boolean;
   cert?: string;
   key?: string;
   ca?: string;
   connString?: string;
   /** `database` was chosen after connecting: it wins over the one of the connection string */
   isDatabaseSwitched?: boolean;
   untrustedConnection: boolean;
   /** The certificate of the server must be trusted, but can be of another host (engines with `sslHostNameOption`) */
   skipHostNameCheck?: boolean;
   ciphers?: string;
   ssh: boolean;
   sshHost?: string;
   sshUser?: string;
   sshPass?: string;
   sshKey?: string;
   sshPort?: number;
   sshPassphrase?: string;
   sshKeepAliveInterval?: number;
   /** sshHost can be a Host of ~/.ssh/config: host name, user, port, keys, agent and jump hosts come from there */
   sshUseConfig?: boolean;
   /** AI agent policy, missing = AI disabled on this connection */
   ai?: Partial<AiConnectionPolicy>;
   /** Databases to attach when it connects (customizations.attachDatabases) */
   attached?: AttachedSource[];
   /** Extensions to load when it connects (customizations.extensions) */
   extensions?: SavedExtension[];
   /** Tables and views at the top of the explorer */
   favorites?: FavoriteTable[];
}

/** Server of a connection, read once on connect (client.serverVersion) */
export interface ServerVersion {
   /** Comparable version (common/libs/versionUtils) */
   number: string;
   name: string;
   arch: string;
   os: string;
   /** MySQL clients: 'maria' when the server is MariaDB */
   flavor?: string;
   /** Version to compare features with, when it differs from number (Azure SQL) */
   featuresVersion?: string;
}

export interface TypeInformations {
   name: string;
   length: boolean;
   scale: boolean;
   collation: boolean;
   unsigned: boolean;
   zerofill: boolean;
   /** First server version with the type (inclusive), see common/customizations/resolve.ts */
   minVersion?: string;
   /** First server version without the type (exclusive) */
   maxVersion?: string;
}

export interface TypesGroup {
   group: string;
   types: TypeInformations[];
}

// Tables
/** When a temporary table loses its rows: at the end of the connection, or of the transaction */
export type TemporaryRows = 'PRESERVE ROWS' | 'DELETE ROWS';

export interface TableInfos {
   name: string;
   type: string;
   rows: number;
   engine: string;
   comment: string;
   size: number | false;
   collation: string;
   autoIncrement?: boolean;
   /** Of the temporary tables that belong to the schema: each connection sees only its own rows */
   temporary?: TemporaryRows | '';
   /** File of the server with the rows of an external table */
   externalFile?: string;
}

export type TableOptions = Partial<TableInfos>;

/** An index of the table of a result, in the columns that are part of it */
export interface ColumnIndex {
   name: string;
   type: string;
   fields: string[];
}

export interface ColumnForeign {
   constraintName: string;
   refSchema: string;
   refTable: string;
   refField: string;
}

export interface TableField {
   // eslint-disable-next-line camelcase
   _antares_id?: string;
   name: string;
   type: string;
   schema: string;
   table?: string;
   numPrecision?: number;
   numLength?: number;
   datePrecision?: number;
   charLength?: number;
   numScale?: number;
   nullable?: boolean;
   unsigned?: boolean;
   zerofill?: boolean;
   order?: number;
   default?: string;
   defaultType?: string;
   enumValues?: string;
   charset?: string;
   collation?: string;
   autoIncrement?: boolean;
   /** The database numbers it without AUTO_INCREMENT: identity (PostgreSQL, Firebird), INTEGER PRIMARY KEY (SQLite) */
   isIdentity?: boolean;
   isArray?: boolean;
   onUpdate?: string;
   comment?: string;
   /** Column-level CHECK clause kept when the column is changed (MariaDB JSON columns: `json_valid(`col`)`) */
   check?: string;
   /** Expression of a generated (computed) column, `undefined` for a plain column */
   generated?: string;
   /** Storage of a generated column */
   generatedStorage?: 'VIRTUAL' | 'STORED';
   /** Filled only by the database without an expression: rowversion and period columns of temporal tables (SQL Server) */
   isSystemValue?: boolean;
   /** Column to place this column after, `false` for FIRST, `undefined` to keep the current position */
   after?: string | false;
   orgName?: string;
   /** Changed columns: generation of the original column */
   orgGenerated?: string;
   orgGeneratedStorage?: 'VIRTUAL' | 'STORED';
   length?: number | false;
   alias: string;
   tableAlias: string;
   orgTable: string;
   key?: 'pri' | 'uni' | 'mul' | 'fk' | '';
   /** Column of a result: the indexes of its table that have it, and the foreign keys it's part of */
   indexes?: ColumnIndex[];
   foreigns?: ColumnForeign[];
}

export interface TableIndex {
   // eslint-disable-next-line camelcase
   _antares_id?: string;
   name: string;
   fields: string[];
   type: string;
   comment?: string;
   indexType?: string;
   indexComment?: string;
   cardinality?: number;
   /** Predicate of a partial index, without WHERE */
   where?: string;
   /** Those of `fields` in descending order */
   descending?: string[];
   /** Columns stored in the index out of its key (INCLUDE) */
   include?: string[];
   oldType?: string;
   oldName?: string;
   oldWhere?: string;
}

export interface TableForeign {
   // eslint-disable-next-line camelcase
   _antares_id?: string;
   constraintName: string;
   refSchema: string;
   table: string;
   refTable: string;
   field: string;
   refField: string;
   onUpdate: string;
   onDelete: string;
   oldName?: string;
}

/** A column as shown in the schema diagram */
export interface SchemaDiagramField {
   name: string;
   type: string;
   key?: TableField['key'];
   nullable?: boolean;
}

export interface SchemaDiagramTable {
   name: string;
   fields: SchemaDiagramField[];
}

/** A foreign key column: `table.field` references `refTable.refField` */
export interface SchemaDiagramRelation {
   constraintName: string;
   table: string;
   field: string;
   refSchema: string;
   refTable: string;
   refField: string;
}

/** Tables of a schema with their columns and foreign keys, used to draw the relations diagram */
export interface SchemaDiagram {
   schema: string;
   tables: SchemaDiagramTable[];
   relations: SchemaDiagramRelation[];
}

export interface TableCheck {
   // eslint-disable-next-line camelcase
   _antares_id?: string;
   name: string;
   clause: string;
   /** Name before the edit (alter table changes) */
   oldName?: string;
}

export interface CreateTableParams {
   /** Connection UID */
   uid?: string;
   schema: string;
   fields: TableField[];
   foreigns: TableForeign[];
   indexes: TableIndex[];
   checks?: TableCheck[];
   options: TableOptions;
}

export interface AlterTableParams {
   /** Connection UID */
   uid?: string;
   schema: string;
   table: string;
   additions: TableField[];
   changes: TableField[];
   deletions: TableField[];
   tableStructure: {
      name: string;
      fields: TableField[];
      foreigns: TableForeign[];
      indexes: TableIndex[];
   };
   indexChanges: {
      additions: TableIndex[];
      changes: TableIndex[];
      deletions: TableIndex[];
   };
   foreignChanges: {
      additions: TableForeign[];
      changes: TableForeign[];
      deletions: TableForeign[];
   };
   checkChanges?: {
      additions: TableCheck[];
      changes: TableCheck[];
      deletions: TableCheck[];
   };
   options: TableOptions;
}

// Views
export type ViewInfos = TableInfos
export interface CreateViewParams {
   schema: string;
   name: string;
   algorithm: string;
   definer: string;
   security: string;
   sql: string;
   updateOption: string;
}

export interface AlterViewParams extends CreateViewParams {
   oldName?: string;
}

// Triggers
export interface TriggerInfos {
   name: string;
   statement: string;
   timing: string;
   definer: string;
   event: string;
   table: string;
   sqlMode: string;
   created: Date;
   charset: string;
   enabled?: boolean;
   /** Of a trigger of the whole database, that has no table: ON CONNECT, DDL... It can't be changed */
   databaseEvent?: string;
}

export interface CreateTriggerParams {
   definer?: string;
   schema: string;
   name: string;
   activation: string;
   event: string;
   table: string;
   sql: string;
}

export interface AlterTriggerParams extends CreateTriggerParams {
   oldName?: string;
}

// Routines & Functions

export interface FunctionParam {
   // eslint-disable-next-line camelcase
   _antares_id: string;
   context: string;
   name: string;
   /** null when it can be of any type */
   type: string;
   length: number | string;
   /** Value used when the argument is omitted, as SQL */
   default?: string;
   /** Type to write with the value in a call, where only the types tell which routine is run */
   cast?: string;
   /** Type as it was declared, with what `type` and `length` don't tell: it's written again if they didn't change */
   declared?: { type: string; length: number | string; sql: string };
   notNull?: boolean;
}

export interface RoutineInfos {
   name: string;
   type?: string;
   definer: string;
   created?: string;
   sql?: string;
   updated?: string;
   comment?: string;
   charset?: string;
   security?: string;
   language?: string;
   dataAccess?: string;
   deterministic?: boolean;
   parameters?: FunctionParam[];
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   returns?: any;
   returnsLength?: number | string;
   /** The server doesn't give its code: it can't be changed */
   isUnreadable?: boolean;
   /** Where more routines can have the same name: the parameters that tell this one from the others */
   signature?: string;
   /** In the structure, only where others have the same name: the types of the parameters, shown after the name */
   overload?: string;
}

/** How a routine just saved is found among the ones with its name */
export interface SavedRoutine {
   overload?: string;
}

export type FunctionInfos = RoutineInfos
export type TriggerFunctionInfos = FunctionInfos

export interface CreateRoutineParams {
   name: string;
   parameters?: FunctionParam[];
   definer: string;
   schema: string;
   deterministic: boolean;
   dataAccess: string;
   security: string;
   comment?: string;
   language?: string;
   sql: string;
}

export interface AlterRoutineParams extends CreateRoutineParams {
   oldName?: string;
   signature?: string;
}

export interface CreateFunctionParams {
   name: string;
   parameters?: FunctionParam[];
   definer: string;
   schema: string;
   deterministic: boolean;
   dataAccess: string;
   security: string;
   comment?: string;
   sql: string;
   returns: string;
   returnsLength: number | string;
   language?: string;
}

export interface AlterFunctionParams extends CreateFunctionParams {
   oldName?: string;
   signature?: string;
}

// Events
export interface EventInfos {
   definer?: string;
   schema: string;
   name: string;
   execution: string;
   every: string[];
   starts: string;
   ends: string;
   at: string;
   preserve: boolean;
   state: string;
   comment: string;
   enabled?: boolean;
   sql: string;
}

export type CreateEventParams = EventInfos;

export interface AlterEventParams extends CreateEventParams {
   oldName?: string;
}

// User-defined types (PostgreSQL)
export type UserTypeKind = 'enum' | 'composite' | 'domain' | 'range';

/** Item of the explorer structure */
export interface UserTypeInfos {
   name: string;
   kind: UserTypeKind;
}

/** `oldName` is set on the items that exist on the server (absent on new ones) */
export interface UserTypeEnumValue { name: string; oldName?: string }
export interface UserTypeAttribute { name: string; type: string; oldName?: string }
export interface UserTypeCheck { name: string; clause: string; oldName?: string }

export interface UserTypeDetails {
   schema: string;
   name: string;
   kind: UserTypeKind;
   comment: string;
   /** enum labels, in order */
   values: UserTypeEnumValue[];
   /** composite */
   attributes: UserTypeAttribute[];
   /** domain: base type; range: subtype */
   baseType: string;
   /** domain */
   notNull: boolean;
   /** domain: default expression */
   default: string;
   /** domain: CHECK constraints */
   checks: UserTypeCheck[];
}

export interface AlterUserTypeParams {
   type: UserTypeDetails;
   /** Details read from the server before the changes */
   original: UserTypeDetails;
}

// Sequences

/** Item of the explorer structure */
export interface SequenceInfos {
   name: string;
}

/** Numbers are strings: they can be bigger than the ones of JavaScript. Empty ones take the default of the engine */
export interface SequenceDetails {
   schema: string;
   name: string;
   comment: string;
   /** First value of a new sequence, next one of an existing sequence */
   nextValue: string;
   increment: string;
   minValue: string;
   maxValue: string;
   /** Starts again after the last value */
   cycle: boolean;
   /** Columns with a default that takes its values, as `table.column` */
   usedBy?: string[];
}

export interface AlterSequenceParams {
   sequence: SequenceDetails;
   /** Details read from the server before the changes */
   original: SequenceDetails;
}

// Schema
export interface SchemaInfos {
   name: string;
   size: number;
   tables: TableInfos[];
   functions: FunctionInfos[];
   procedures: RoutineInfos[];
   triggers: TriggerInfos[];
   schedulers: EventInfos[];
   userTypes?: UserTypeInfos[];
   sequences?: SequenceInfos[];
}

export interface CollationInfos {
   charset: string;
   collation: string;
   compiled: boolean;
   default: boolean;
   id: string | number;
   sortLen: number;
}

// Users management
/** Identifies an account: `host` exists only on MySQL/MariaDB, `plugin` only on Firebird */
export interface UserIdentity {
   name: string;
   host?: string;
   plugin?: string;
}

export type UserAttributeValue = string | number | boolean | null;

/** An account property besides name, host and password, described by the engine so the UI stays engine-agnostic */
export interface UserAttributeDefinition {
   /** Key in UserDetails.attributes, also the i18n label key (users.<name>) */
   name: string;
   type: 'boolean' | 'number' | 'text' | 'datetime';
   group: 'account' | 'limits';
   /** The connected user can't change it (missing privileges) */
   disabled?: boolean;
   /** Shown but never editable (e.g. authentication plugin) */
   readonly?: boolean;
   /** Value of new accounts */
   default?: UserAttributeValue;
   /** Smallest accepted number */
   min?: number;
}

/** Objects of one kind (databases, schemas) on which privileges can be granted */
export interface UserPrivilegeScope {
   /** i18n key of the object kind: database | schema */
   name: 'database' | 'schema';
   objects: string[];
   privileges: string[];
}

/** A server setting shown by the Variables tool: name and value, the other fields where the engine has them */
export interface ServerVariable {
   name: string;
   value: string;
   /** MySQL: value of the current session, only when it differs from the global one */
   sessionValue?: string;
   defaultValue?: string;
   unit?: string;
   category?: string;
   description?: string;
   /** Where the value comes from (configuration file, default, client, ...) */
   source?: string;
   restartRequired?: boolean;
   min?: string;
   max?: string;
   /** Changes apply without a restart */
   dynamic?: boolean;
}

export interface ServerVariablesResult {
   /** Fields filled by the engine, in display order */
   columns: (keyof ServerVariable)[];
   rows: ServerVariable[];
}

export interface UsersManagementInfo {
   currentUser: UserIdentity;
   /** Create, alter and drop other accounts */
   canManage: boolean;
   /** Accounts have a host part (user@host) */
   hasHost: boolean;
   /** Name (and host) of existing accounts can change */
   canRename: boolean;
   /** New accounts need a password */
   passwordRequired: boolean;
   attributes: UserAttributeDefinition[];
   globalPrivileges: string[];
   scopes: UserPrivilegeScope[];
   /** Roles that can be granted. null = the engine has no roles */
   roles: string[] | null;
}

export interface UserAccount extends UserIdentity {
   /** The connected user can alter it (only the password if it's the connected user without management privileges) */
   editable: boolean;
   /** Can't log in (locked, inactive, NOLOGIN) */
   disabled?: boolean;
}

export interface UserDetails extends UserIdentity {
   attributes: Record<string, UserAttributeValue>;
   globalPrivileges: string[];
   /** scope name → object → privileges */
   privileges: Partial<Record<UserPrivilegeScope['name'], Record<string, string[]>>>;
   roles: string[];
}

export interface SaveUserParams {
   /** Current state, missing for new accounts */
   original?: UserDetails;
   user: UserDetails;
   /** New password; empty/undefined = unchanged */
   password?: string;
}

// Query
export interface QueryBuilderObject {
   schema: string;
   select: string[];
   from: string;
   where: string[];
   groupBy: string[];
   orderBy: string[];
   limit: number;
   offset: number;
   join: string[];
   update: string[];
   insert: Record<string, string | boolean | number>[];
   delete: boolean;
}

export interface QueryParams {
   nest?: boolean;
   details?: boolean;
   split?: boolean;
   comments?: boolean;
   autocommit?: boolean;
   schema?: string;
   tabUid?: string;
   /** Logged instead of the SQL (e.g. with masked passwords) */
   logContent?: string;
   /** PostgreSQL: the server refuses a text with more than one statement, instead of running them all */
   singleStatement?: boolean;
   /**
    * Rows kept of each result set (query tabs): the others are not loaded and the result is `truncated`.
    * A whole huge result would exceed the memory of the app
    */
   maxRows?: number;
}

/**
 * @deprecated Use TableFIeld
 */
export type QueryField = TableField

export interface QueryForeign {
   schema: string;
   table: string;
   field: string;
   position: number;
   constraintPosition: number;
   constraintName: string;
   refSchema: string;
   refTable: string;
   refField: string;
   onUpdate: string;
   onDelete: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface QueryResult<T = any> {
   rows: T[];
   report: { affectedRows: number };
   fields: QueryField[];
   keys: QueryForeign[];
   duration: number;
   /** The result set had more rows than `maxRows` */
   truncated?: boolean;
}

/** Where a script stopped: attached to the error of a failed statement (raw's `scriptError`) */
export interface ScriptErrorContext {
   /** Position of the failed statement, from 1, among the statements of the script */
   statementIndex: number;
   statementCount: number;
   /** Text of the failed statement */
   statement: string;
   /** Results of the statements run before it */
   results: QueryResult[];
   /** Part of the statement where the engine says it failed, when it tells */
   errorRange?: { from: number; to: number };
}
