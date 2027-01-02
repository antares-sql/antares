import * as antares from 'common/interfaces/antares';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { parseSQLServerPlan } from 'common/libs/explain/sqlserver';
import { removeOuterComments } from 'common/libs/sqlUtils';
import { columnKeys, groupTableIndexes } from 'common/libs/tableIndexes';
import sql = require('mssql');

import { STREAM_BATCH_SIZE } from '../db/core/batchRows';
import { CancelQueriesCapability, DatabaseClient, DatabasesCapability, DbConfigCapability, ExplainCapability, FunctionsCapability, RoutinesCapability, RowsBatch, SchemaIdentityCapability, SchemasCapability, StreamRowsCapability, TableCheckCapability, TableDdlCapability, TriggerToggleCapability, UsersCapability } from '../db/core/contracts';
import { arrayRowsToObjects, uniqueColumnNames } from '../db/core/resultRows';
import { failedStatement } from '../db/core/scriptError';
import { startsTransaction, withRollbackNote } from '../db/core/scriptTransactions';
import { maskSecrets } from '../db/core/users';
import { ModuleHeader, moduleHeader, viewBody, viewHeader, withLineFeeds } from '../db/engines/sqlserver/moduleText';
import { SQLServerConnections, SQLServerParams } from '../db/engines/sqlserver/SQLServerConnections';
import { SQLServerDdl, ViewIndex } from '../db/engines/sqlserver/SQLServerDdl';
import { SQLServerDialect } from '../db/engines/sqlserver/SQLServerDialect';
import { ConfigurationRow, mapSqlServerConfigurations, moduleBody, parseVersion, referentialAction, sqlServerErrorHints, typeLength, unwrapDefault } from '../db/engines/sqlserver/SQLServerParsers';
import { databasePrivileges, DatabaseUsers, SQLServerUsers } from '../db/engines/sqlserver/SQLServerUsers';
import { convertRow, resultLength, typeName } from '../db/engines/sqlserver/SQLServerValues';
import { BaseClient } from './BaseClient';

/** Shown for an expression without an alias, as in SQL Server Management Studio: the server gives it no name */
const NO_COLUMN_NAME = '(No column name)';
/** Types whose max_length is in bytes of 2-byte characters */
const UNICODE_TYPES = ['nchar', 'nvarchar'];
/** Types with a length (max_length, -1 = MAX) */
const LENGTH_TYPES = ['char', 'varchar', 'nchar', 'nvarchar', 'binary', 'varbinary'];
/** Types with a fractional seconds precision (scale) */
const DATE_PRECISION_TYPES = ['time', 'datetime2', 'datetimeoffset'];
/** Types with precision and scale */
const DECIMAL_TYPES = ['decimal', 'numeric'];

/* eslint-disable camelcase */
/** Column of a result set described by sp_describe_first_result_set (browse information mode 1) */
interface DescribedColumn {
   name: string;
   source_schema: string | null;
   source_table: string | null;
   source_column: string | null;
}
/* eslint-enable camelcase */

interface ResultColumn {
   name: string;
   type: string;
   length?: number;
   precision?: number;
   scale?: number;
}

type ResultField = Omit<antares.TableField, 'key'> & { key?: string };

/** SERVERPROPERTY('EngineEdition') of the always up to date Azure services */
const AZURE_EDITIONS = [5, 8];
/** Newer than any SQL Server version: every versioned feature applies */
const LATEST_VERSION = '999';

export class SQLServerClient extends BaseClient implements DatabaseClient, SchemasCapability, DatabasesCapability, DbConfigCapability, CancelQueriesCapability, TableCheckCapability, TableDdlCapability, TriggerToggleCapability, RoutinesCapability, FunctionsCapability, UsersCapability, StreamRowsCapability, ExplainCapability, SchemaIdentityCapability {
   protected readonly _ddl = new SQLServerDdl();
   protected readonly _dialect = new SQLServerDialect();
   private readonly _users = new SQLServerUsers();
   private _schema?: string;
   private readonly _connections: SQLServerConnections;

   _params: SQLServerParams;

   constructor (args: antares.ClientParams) {
      super(args);

      this._schema = null;
      this._connections = new SQLServerConnections(this._params, this._poolSize);
   }

   /** N'...' literal */
   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   /** OBJECT_ID() argument of a schema-qualified object */
   private _objectId (schema: string, name: string) {
      return `OBJECT_ID(${this._str(`${this._dialect.quoteIdentifier(schema)}.${this._dialect.quoteIdentifier(name)}`)})`;
   }

   getTypeInfo (type: string): antares.TypeInformations {
      return this._ddl.getTypeInfo(type);
   }

   getDbConfig () {
      return this._connections.getDbConfig();
   }

   connect () {
      return this._connections.connect();
   }

   /** A new single-session pool (the exporter streams on its own connection: close it when done) */
   getConnection () {
      return this._connections.createConnection();
   }

   ping () {
      return this.raw('SELECT 1');
   }

   destroy () {
      this._connections.destroy();
   }

   /** SQL Server has no per-session default schema: queries of the app are always schema-qualified */
   use (schema?: string) {
      this._schema = schema;
   }

   /**
    * Column collations. Kana/width/variation selector sensitive and legacy _BIN variants are left out:
    * they are thousands and rarely used
    */
   async getCollations () {
      const { rows } = await this.raw<antares.QueryResult<{ name: string; isDefault: number }>>(`
         SELECT name, CASE WHEN name = CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) THEN 1 ELSE 0 END AS isDefault
         FROM sys.fn_helpcollations()
         WHERE name NOT LIKE '%[_]KS%' AND name NOT LIKE '%[_]WS%' AND name NOT LIKE '%[_]VSS%' AND name NOT LIKE '%[_]BIN'
         ORDER BY name
      `);

      return rows.map(row => ({
         charset: '',
         collation: row.name,
         compiled: true,
         default: !!row.isDefault,
         id: null as null,
         sortLen: 0
      }));
   }

   /** Server configuration options (sp_configure) */
   async getVariables () {
      const { rows } = await this.raw<antares.QueryResult<ConfigurationRow>>(
         'SELECT name, value_in_use AS value, minimum, maximum, description, is_dynamic FROM sys.configurations ORDER BY name'
      );
      return mapSqlServerConfigurations(rows);
   }

   async getDefaultCollation (): Promise<string | null> {
      return null;
   }

   async getEngines () {
      return {
         name: 'SQL Server',
         support: 'YES',
         comment: '',
         isDefault: true
      };
   }

   async getVersion () {
      const { rows } = await this.raw<antares.QueryResult<{ version: string; number: string; edition: number }>>(`
         SELECT @@VERSION AS version, CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)) AS number,
            CAST(SERVERPROPERTY('EngineEdition') AS int) AS edition
      `);
      const info = parseVersion(rows[0].version);
      return {
         ...info,
         number: rows[0].number || info.number,
         // Azure SQL Database (5) and Managed Instance (8) report 12.0.x but have the latest features
         ...(AZURE_EDITIONS.includes(Number(rows[0].edition)) ? { featuresVersion: LATEST_VERSION } : {})
      };
   }

   async getDatabases () {
      const { rows } = await this.raw<antares.QueryResult<{ name: string }>>('SELECT name FROM sys.databases WHERE HAS_DBACCESS(name) = 1 ORDER BY name');
      return rows.map(row => row.name);
   }

   async getStructure (schemas: Set<string>) {
      /* eslint-disable camelcase */
      interface ObjectRow {
         schema_name: string;
         name: string;
         type: string;
         comment: string | null;
         rows: number | null;
         size: number | null;
      }

      interface TriggerRow {
         schema_name: string;
         name: string;
         table_name: string;
         is_disabled: boolean;
      }
      /* eslint-enable camelcase */

      // Fixed database role schemas (db_owner, db_datareader...) and guest hold no objects
      const { rows: databases } = await this.raw<antares.QueryResult<{ name: string }>>(`
         SELECT name FROM sys.schemas
         WHERE NOT (schema_id >= 16384 AND schema_id < 16400) AND name <> 'guest'
         ORDER BY name
      `);

      const schemaList = [...schemas].map(schema => this._str(schema)).join(', ');
      let objects: ObjectRow[] = [];
      let triggers: TriggerRow[] = [];

      if (schemaList) {
         ({ rows: objects } = await this.raw<antares.QueryResult<ObjectRow>>(`
            SELECT s.name AS schema_name, o.name, RTRIM(o.type) AS type,
               CAST(ep.value AS nvarchar(max)) AS comment, st.rows, st.size
            FROM sys.all_objects o
            JOIN sys.schemas s ON s.schema_id = o.schema_id
            LEFT JOIN sys.extended_properties ep ON ep.class = 1 AND ep.major_id = o.object_id AND ep.minor_id = 0 AND ep.name = 'MS_Description'
            OUTER APPLY (
               SELECT SUM(CASE WHEN p.index_id IN (0, 1) AND a.type = 1 THEN p.rows ELSE 0 END) AS rows,
                  SUM(a.total_pages) * 8192 AS size
               FROM sys.partitions p
               JOIN sys.allocation_units a ON a.container_id = p.partition_id
               WHERE o.type = 'U' AND p.object_id = o.object_id
            ) st
            WHERE s.name IN (${schemaList})
            AND o.type IN ('U', 'V', 'P', 'PC', 'FN', 'IF', 'TF', 'FS', 'FT')
            ORDER BY o.name
         `));

         ({ rows: triggers } = await this.raw<antares.QueryResult<TriggerRow>>(`
            SELECT s.name AS schema_name, t.name, OBJECT_NAME(t.parent_id) AS table_name, t.is_disabled
            FROM sys.triggers t
            JOIN sys.objects o ON o.object_id = t.object_id
            JOIN sys.schemas s ON s.schema_id = o.schema_id
            WHERE t.parent_class = 1 AND s.name IN (${schemaList})
            ORDER BY t.name
         `));
      }

      return databases.map(({ name }) => {
         // eslint-disable-next-line camelcase
         const inSchema = <T extends { schema_name: string }>(rows: T[]) => rows.filter(row => row.schema_name === name);
         const schemaObjects = schemas.has(name) ? inSchema(objects) : [];
         const routines = (types: string[]) => schemaObjects
            .filter(object => types.includes(object.type))
            .map(object => ({ name: object.name, type: object.type, security: '' }));
         const tables = schemaObjects
            .filter(object => object.type === 'U' || object.type === 'V')
            .map(object => ({
               name: object.name,
               type: object.type === 'V' ? 'view' : 'table',
               rows: object.rows !== null ? Number(object.rows) : null,
               size: object.size !== null ? Number(object.size) : 0,
               collation: '',
               comment: object.comment ?? '',
               engine: ''
            }));

         return {
            name,
            size: tables.reduce((acc, table) => acc + (table.size || 0), 0),
            tables,
            functions: routines(['FN', 'IF', 'TF', 'FS', 'FT']),
            procedures: routines(['P', 'PC']),
            triggers: (schemas.has(name) ? inSchema(triggers) : []).map(trigger => ({
               name: trigger.name,
               orgName: trigger.name,
               definer: '',
               table: trigger.table_name,
               sqlMode: '',
               enabled: !trigger.is_disabled
            })),
            triggerFunctions: [] as null[],
            schedulers: [] as null[],
            userTypes: [] as null[]
         };
      });
   }

   async getTableColumns ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface ColumnRow {
         name: string;
         column_id: number;
         type_name: string;
         system_type: string;
         max_length: number;
         precision: number;
         scale: number;
         is_nullable: boolean;
         is_identity: boolean;
         is_computed: boolean;
         /** Period columns of temporal tables: 1 row start, 2 row end */
         generated_always_type: number;
         collation_name: string | null;
         default_definition: string | null;
         default_name: string | null;
         identity_seed: string | null;
         identity_increment: string | null;
         computed_definition: string | null;
         is_persisted: boolean | null;
         comment: string | null;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<ColumnRow>>(`
         SELECT c.name, c.column_id, TYPE_NAME(c.user_type_id) AS type_name, COALESCE(TYPE_NAME(c.system_type_id), TYPE_NAME(c.user_type_id)) AS system_type,
            c.max_length, c.precision, c.scale, c.is_nullable, c.is_identity, c.is_computed, c.generated_always_type, c.collation_name,
            dc.definition AS default_definition, CASE WHEN dc.is_system_named = 0 THEN dc.name END AS default_name, cc.definition AS computed_definition, cc.is_persisted,
            CAST(ic.seed_value AS varchar(40)) AS identity_seed, CAST(ic.increment_value AS varchar(40)) AS identity_increment,
            CAST(ep.value AS nvarchar(max)) AS comment
         FROM sys.all_columns c
         LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id
         LEFT JOIN sys.computed_columns cc ON cc.object_id = c.object_id AND cc.column_id = c.column_id
         LEFT JOIN sys.identity_columns ic ON ic.object_id = c.object_id AND ic.column_id = c.column_id
         LEFT JOIN sys.extended_properties ep ON ep.class = 1 AND ep.major_id = c.object_id AND ep.minor_id = c.column_id AND ep.name = 'MS_Description'
         WHERE c.object_id = ${this._objectId(schema, table)}
         ORDER BY c.column_id
      `);

      return rows.map(column => {
         const base = column.system_type;
         // VECTOR (SQL Server 2025) is stored as VARBINARY: 8 bytes of header and 4 per dimension (float32)
         const isVector = column.type_name === 'vector';
         // MAX lengths are types of their own (NVARCHAR(MAX)); user-defined alias types keep their name
         const isAlias = column.type_name !== base && !isVector;
         const charLength = isVector
            ? (column.max_length - 8) / 4
            : LENGTH_TYPES.includes(base) && column.max_length !== -1
               ? UNICODE_TYPES.includes(base) ? column.max_length / 2 : column.max_length
               : null;

         return {
            name: column.name,
            key: null as null,
            type: isAlias || isVector ? column.type_name.toUpperCase() : typeName(base, column.max_length),
            schema,
            table,
            numPrecision: DECIMAL_TYPES.includes(base) || ['float'].includes(base) ? column.precision : null,
            numLength: DECIMAL_TYPES.includes(base) ? column.precision : null,
            numScale: DECIMAL_TYPES.includes(base) ? column.scale : null,
            datePrecision: DATE_PRECISION_TYPES.includes(base) ? column.scale : null,
            charLength,
            nullable: !!column.is_nullable,
            unsigned: null as null,
            zerofill: null as null,
            order: column.column_id,
            default: column.is_computed ? null : unwrapDefault(column.default_definition),
            /** Name given to the default constraint (system generated names are not kept) */
            defaultConstraint: column.default_name ?? undefined,
            /** IDENTITY(seed, increment) when not (1, 1) */
            identity: column.is_identity && (column.identity_seed !== '1' || column.identity_increment !== '1')
               ? `${column.identity_seed},${column.identity_increment}`
               : undefined,
            charset: null as null,
            collation: column.collation_name,
            autoIncrement: !!column.is_identity,
            onUpdate: null as null,
            comment: column.comment ?? '',
            generated: column.is_computed ? unwrapDefault(column.computed_definition) : undefined,
            generatedStorage: column.is_computed ? column.is_persisted ? 'STORED' as const : 'VIRTUAL' as const : undefined,
            ...column.generated_always_type || base === 'timestamp' ? { isSystemValue: true } : {}
         };
      });
   }

   async getTableApproximateCount ({ schema, table }: { schema: string; table: string }): Promise<number> {
      const { rows } = await this.raw(`SELECT SUM(rows) AS count FROM sys.partitions WHERE object_id = ${this._objectId(schema, table)} AND index_id IN (0, 1)`);
      return rows.length ? Number(rows[0].count) || 0 : 0;
   }

   async getTableOptions ({ schema, table }: { schema: string; table: string }) {
      const structure = await this.getStructure(new Set([schema]));
      const options = structure.find(s => s.name === schema)?.tables.find(t => t.name === table);
      return options ?? {};
   }

   async getTableIndexes ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface IndexRow {
         name: string;
         column_name: string;
         is_primary_key: boolean;
         is_unique: boolean;
         filter_definition: string | null;
         type_desc: string;
         is_descending_key: boolean;
         is_included_column: boolean;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<IndexRow>>(`
         SELECT i.name, c.name AS column_name, i.is_primary_key, i.is_unique, i.filter_definition, i.type_desc, ic.is_descending_key, ic.is_included_column
         FROM sys.indexes i
         JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
         JOIN sys.all_columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
         WHERE i.object_id = ${this._objectId(schema, table)} AND i.type > 0 AND i.is_hypothetical = 0
            AND (ic.key_ordinal > 0 OR ic.is_included_column = 1 OR i.type > 2) -- Not the column that divides a table in partitions
         ORDER BY i.name, ic.key_ordinal, ic.index_column_id
      `);

      const included = new Map<string, string[]>();
      for (const row of rows.filter(row => row.is_included_column))
         included.set(row.name, [...included.get(row.name) ?? [], row.column_name]);

      return rows.filter(row => !row.is_included_column).map(row => ({
         name: row.name,
         column: row.column_name,
         type: row.is_primary_key ? 'PRIMARY' : row.is_unique ? 'UNIQUE' : 'INDEX',
         indexType: row.type_desc,
         ...(row.filter_definition ? { where: unwrapDefault(row.filter_definition) } : {}),
         ...(row.is_descending_key ? { descending: true } : {}),
         ...(included.has(row.name) ? { include: included.get(row.name) } : {})
      }));
   }

   async getTableChecks ({ schema, table }: { schema: string; table: string }): Promise<antares.TableCheck[]> {
      const { rows } = await this.raw<antares.QueryResult<{ name: string; definition: string }>>(`
         SELECT name, definition FROM sys.check_constraints
         WHERE parent_object_id = ${this._objectId(schema, table)}
         ORDER BY name
      `);

      return rows.map(row => ({ name: row.name, clause: unwrapDefault(row.definition) }));
   }

   async getKeyUsage ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface KeyRow {
         constraint_name: string;
         table_schema: string;
         table_name: string;
         column_name: string;
         position: number;
         ref_schema: string;
         ref_table: string;
         ref_column: string;
         update_action: string;
         delete_action: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<KeyRow>>(`
         SELECT fk.name AS constraint_name, ps.name AS table_schema, pt.name AS table_name, pc.name AS column_name,
            fkc.constraint_column_id AS position, rs.name AS ref_schema, rt.name AS ref_table, rc.name AS ref_column,
            fk.update_referential_action_desc AS update_action, fk.delete_referential_action_desc AS delete_action
         FROM sys.foreign_keys fk
         JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
         JOIN sys.objects pt ON pt.object_id = fk.parent_object_id
         JOIN sys.schemas ps ON ps.schema_id = pt.schema_id
         JOIN sys.columns pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id
         JOIN sys.objects rt ON rt.object_id = fk.referenced_object_id
         JOIN sys.schemas rs ON rs.schema_id = rt.schema_id
         JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id
         WHERE fk.parent_object_id = ${this._objectId(schema, table)}
         ORDER BY fk.name, fkc.constraint_column_id
      `);

      return rows.map(row => ({
         schema: row.table_schema,
         table: row.table_name,
         field: row.column_name,
         position: row.position,
         constraintPosition: row.position,
         constraintName: row.constraint_name,
         refSchema: row.ref_schema,
         refTable: row.ref_table,
         refField: row.ref_column,
         onUpdate: referentialAction(row.update_action),
         onDelete: referentialAction(row.delete_action)
      }));
   }

   async getUsers () {
      const { rows } = await this.raw<antares.QueryResult<{ name: string }>>('SELECT name FROM sys.server_principals WHERE type IN (\'S\', \'U\', \'G\', \'E\', \'X\') ORDER BY name');
      return rows.map(row => ({ name: row.name, host: '', password: '' }));
   }

   /** Logins (SQL, Windows users and groups, Entra ID), without the internal certificate ones (##...##) */
   private readonly _loginTypes = '(\'S\', \'U\', \'G\', \'E\', \'X\')';

   private async _usersContext () {
      const { rows: [row] } = await this.raw<antares.QueryResult<{ name: string; canManage: number }>>(
         'SELECT SUSER_SNAME() AS name, HAS_PERMS_BY_NAME(NULL, NULL, \'ALTER ANY LOGIN\') AS canManage'
      );
      return { currentUser: { name: row.name }, canManage: !!row.canManage };
   }

   /** Databases where privileges can be granted: online and accessible */
   private async _userDatabases () {
      const { rows } = await this.raw<antares.QueryResult<{ name: string }>>(
         'SELECT name FROM sys.databases WHERE state = 0 AND HAS_DBACCESS(name) = 1 AND name <> \'tempdb\' ORDER BY name'
      );
      return rows.map(row => row.name);
   }

   async getUsersManagementInfo (): Promise<antares.UsersManagementInfo> {
      const { currentUser, canManage } = await this._usersContext();
      const { rows: roles } = await this.raw<antares.QueryResult<{ name: string }>>('SELECT name FROM sys.server_principals WHERE type = \'R\' AND name <> \'public\' ORDER BY name');
      // CONNECT SQL is granted to every new login: it's not offered
      const { rows: permissions } = await this.raw<antares.QueryResult<{ name: string }>>(
         'SELECT DISTINCT permission_name AS name FROM sys.fn_builtin_permissions(\'SERVER\') WHERE permission_name <> \'CONNECT SQL\' ORDER BY permission_name'
      );

      return {
         currentUser,
         canManage,
         hasHost: false,
         canRename: true,
         passwordRequired: true,
         attributes: [
            { name: 'canLogin', type: 'boolean', group: 'account', default: true, disabled: !canManage },
            { name: 'checkPolicy', type: 'boolean', group: 'account', default: true, disabled: !canManage },
            { name: 'checkExpiration', type: 'boolean', group: 'account', default: false, disabled: !canManage },
            { name: 'defaultDatabase', type: 'text', group: 'account', default: 'master', disabled: !canManage }
         ],
         globalPrivileges: permissions.map(row => row.name),
         scopes: [{ name: 'database', objects: await this._userDatabases(), privileges: databasePrivileges }],
         roles: roles.map(row => row.name)
      };
   }

   async getUsersList (): Promise<antares.UserAccount[]> {
      const { currentUser, canManage } = await this._usersContext();
      const { rows } = await this.raw<antares.QueryResult<{ name: string; isDisabled: boolean }>>(`
         SELECT name, is_disabled AS isDisabled FROM sys.server_principals
         WHERE type IN ${this._loginTypes} AND name NOT LIKE '##%' ORDER BY name
      `);

      return rows.map(row => ({
         name: row.name,
         editable: canManage || row.name === currentUser.name,
         disabled: !!row.isDisabled
      }));
   }

   /** Database user mapped to the login in each accessible database */
   private async _databaseUsers (login: string) {
      const databases = await this._userDatabases();
      if (!databases.length) return {} as DatabaseUsers;

      const union = databases.map(database => `SELECT ${this._str(database)} AS db, name FROM ${this._dialect.quoteIdentifier(database)}.sys.database_principals WHERE sid = SUSER_SID(${this._str(login)}) AND type IN ('S', 'U', 'G', 'E', 'X')`).join(' UNION ALL ');
      const { rows } = await this.raw<antares.QueryResult<{ db: string; name: string }>>(union);
      return Object.fromEntries(rows.map(row => [row.db, row.name])) as DatabaseUsers;
   }

   async getUserDetails (user: antares.UserIdentity): Promise<antares.UserDetails> {
      /* eslint-disable camelcase */
      interface LoginRow {
         name: string;
         principal_id: number;
         is_disabled: boolean;
         default_database_name: string;
         is_policy_checked: boolean | null;
         is_expiration_checked: boolean | null;
      }
      /* eslint-enable camelcase */

      const { rows: [login] } = await this.raw<antares.QueryResult<LoginRow>>(`
         SELECT p.name, p.principal_id, p.is_disabled, p.default_database_name, l.is_policy_checked, l.is_expiration_checked
         FROM sys.server_principals p LEFT JOIN sys.sql_logins l ON l.principal_id = p.principal_id
         WHERE p.name = ${this._str(user.name)}
      `);
      if (!login) throw new Error(`User ${user.name} not found`);

      const { rows: roles } = await this.raw<antares.QueryResult<{ name: string }>>(`
         SELECT r.name FROM sys.server_role_members m JOIN sys.server_principals r ON r.principal_id = m.role_principal_id
         WHERE m.member_principal_id = ${login.principal_id} ORDER BY r.name
      `);
      const { rows: permissions } = await this.raw<antares.QueryResult<{ name: string }>>(`
         SELECT permission_name AS name FROM sys.server_permissions
         WHERE grantee_principal_id = ${login.principal_id} AND state IN ('G', 'W') AND class = 100 AND permission_name <> 'CONNECT SQL'
         ORDER BY permission_name
      `);

      const users = await this._databaseUsers(user.name);
      const database: Record<string, string[]> = {};
      for (const [db, name] of Object.entries(users)) {
         const ref = this._dialect.quoteIdentifier(db);
         const { rows } = await this.raw<antares.QueryResult<{ privilege: string }>>(`
            SELECT N'CONNECT' AS privilege FROM ${ref}.sys.database_permissions p
            JOIN ${ref}.sys.database_principals u ON u.principal_id = p.grantee_principal_id
            WHERE u.name = ${this._str(name)} AND p.permission_name = 'CONNECT' AND p.state IN ('G', 'W') AND p.class = 0
            UNION ALL
            SELECT r.name FROM ${ref}.sys.database_role_members m
            JOIN ${ref}.sys.database_principals u ON u.principal_id = m.member_principal_id
            JOIN ${ref}.sys.database_principals r ON r.principal_id = m.role_principal_id
            WHERE u.name = ${this._str(name)}
         `);
         database[db] = rows.map(row => row.privilege).filter(privilege => databasePrivileges.includes(privilege));
      }

      return {
         name: login.name,
         attributes: {
            canLogin: !login.is_disabled,
            checkPolicy: !!login.is_policy_checked,
            checkExpiration: !!login.is_expiration_checked,
            defaultDatabase: login.default_database_name
         },
         globalPrivileges: permissions.map(row => row.name),
         privileges: { database },
         roles: roles.map(row => row.name)
      };
   }

   /** Runs users management statements one by one, with passwords masked in the logs */
   private async _runUserStatements (statements: string[], secrets: string[] = []) {
      const quoted = secrets.filter(Boolean).map(secret => this._str(secret));
      for (const statement of statements)
         await this.raw(statement, { split: false, logContent: maskSecrets(statement, quoted) });
   }

   async createUser (params: antares.SaveUserParams) {
      await this._runUserStatements(this._users.createUser(params), [params.password]);
   }

   async alterUser (params: antares.SaveUserParams) {
      const { currentUser, canManage } = await this._usersContext();
      const login = params.original?.name ?? params.user.name;
      // Without ALTER ANY LOGIN, a user changes its own password giving the current one (the one of this connection)
      const oldPassword = params.password && !canManage && login === currentUser.name ? this._params.password : undefined;
      const users = await this._databaseUsers(login);
      await this._runUserStatements(this._users.alterUser(params, users, oldPassword), [params.password, oldPassword]);
   }

   async dropUser (user: antares.UserIdentity) {
      await this._runUserStatements(this._users.dropUser(user, await this._databaseUsers(user.name)));
   }

   async getSchemaIdentity ({ schema }: { schema: string }) {
      const { rows } = await this.raw<antares.QueryResult<{ server: string; name: string; created: string }>>(
         'SELECT CONVERT(nvarchar(256), @@SERVERNAME) AS server, name, CONVERT(nvarchar(40), create_date, 126) AS created FROM sys.databases WHERE database_id = DB_ID()'
      );
      return JSON.stringify([rows[0], schema.toLowerCase()]);
   }

   async createDatabase (params: { name: string }) {
      return await this.raw(this._ddl.createDatabase(params));
   }

   async createSchema (params: { name: string }) {
      return await this.raw(this._ddl.createSchema(params));
   }

   async alterSchema (): Promise<void> {
      return null;
   }

   async dropSchema (params: { database: string }) {
      return await this.raw(this._ddl.dropSchema(params));
   }

   async createTable (params: antares.CreateTableParams) {
      return await this.raw(this._ddl.createTable(params), { split: false });
   }

   /** The current columns decide what changes: ALTER COLUMN is emitted only for what differs */
   async alterTable (params: antares.AlterTableParams) {
      const current = params.changes.length ? await this.getTableColumns({ schema: params.schema, table: params.table }) : [];
      const sql = this._ddl.alterTable(params, current);
      if (sql) return await this.raw(sql, { split: false });
   }

   async duplicateTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.duplicateTable(params));
   }

   /** CREATE TABLE rebuilt from the catalog (SQL Server has no SHOW CREATE TABLE) */
   async getTableDll ({ schema, table }: { schema: string; table: string }) {
      const fields = await this.getTableColumns({ schema, table });
      if (!fields.length) return '';

      const indexes = groupTableIndexes(await this.getTableIndexes({ schema, table }));

      const keyRows = await this.getKeyUsage({ schema, table });
      const foreigns = keyRows.map(key => ({ ...key, table, field: key.field, refField: key.refField }));
      const checks = await this.getTableChecks({ schema, table });
      const structure = await this.getStructure(new Set([schema]));
      const comment = structure.find(s => s.name === schema)?.tables.find(t => t.name === table)?.comment;

      return this._ddl.createTable({
         schema,
         fields: fields as unknown as antares.TableField[],
         indexes,
         foreigns: foreigns as antares.TableForeign[],
         checks,
         options: { name: table, comment }
      }).replaceAll(';\n', ';\nGO\n') + ';\n';
   }

   async truncateTable (params: { schema: string; table: string; force?: boolean }) {
      return await this.raw(params.force ? this._ddl.deleteAllRows(params) : this._ddl.truncateTable(params));
   }

   async dropTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.dropTable(params));
   }

   /** Definition of a module (view, procedure, function, trigger) */
   private async _moduleDefinition (schema: string, name: string): Promise<string | null> {
      const { rows } = await this.raw<antares.QueryResult<{ definition: string }>>(`SELECT OBJECT_DEFINITION(${this._objectId(schema, name)}) AS definition`);
      return rows[0]?.definition ?? null;
   }

   async getViewInformations ({ schema, view }: { schema: string; view: string }) {
      const definition = withLineFeeds(await this._moduleDefinition(schema, view) ?? '');
      const header = viewHeader(definition);

      return {
         algorithm: '',
         definer: '',
         security: '',
         updateOption: '',
         sql: header ? viewBody(definition, header) : moduleBody(definition),
         name: view
      };
   }

   /** Module DDL is the only statement of its batch */
   private _runModule (sql: string) {
      return this.raw(sql, { split: false });
   }

   /**
    * Changes a module (view, trigger, procedure, function) with CREATE OR ALTER, which keeps its permissions.
    * A renamed one is created with the new name before the old one is dropped (sp_rename leaves the
    * definition in sys.sql_modules with the old name).
    */
   private async _alterModule (oldName: string | undefined, name: string, create: (orAlter: boolean) => string, drop: () => string) {
      if (!oldName || oldName === name)
         return await this._runModule(create(true));

      await this._runModule(create(false));
      return await this.raw(drop());
   }

   async createView (params: antares.CreateViewParams) {
      return await this._runModule(this._ddl.createView(params));
   }

   /** Indexes of a view with all their options, the clustered one first */
   async getViewIndexes ({ schema, view }: { schema: string; view: string }) {
      const columns = (condition: string, order: string, suffix = '') => `(
         SELECT STRING_AGG(CONVERT(nvarchar(max), QUOTENAME(c.name))${suffix}, ', ') WITHIN GROUP (ORDER BY ic.${order})
         FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
         WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ${condition})`;

      const compression = (expression: string) => `(
         SELECT ${expression} FROM sys.partitions p
         WHERE p.object_id = i.object_id AND p.index_id = i.index_id AND p.data_compression_desc NOT IN ('NONE', 'COLUMNSTORE'))`;

      const { rows } = await this.raw<antares.QueryResult<ViewIndex>>(`
         SELECT i.*, i.type_desc AS kind, s.no_recompute, d.name AS space,
            ${columns('ic.key_ordinal > 0', 'key_ordinal', ' + CASE ic.is_descending_key WHEN 1 THEN \' DESC\' ELSE \'\' END')} AS keys,
            ${columns('ic.is_included_column = 1', 'index_column_id')} AS included,
            (SELECT c.name FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
               WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.partition_ordinal = 1) AS partition_column,
            CASE d.type WHEN 'PS' THEN ${compression('STRING_AGG(CONCAT(CONVERT(nvarchar(max), \'DATA_COMPRESSION = \'), p.data_compression_desc, \' ON PARTITIONS (\', p.partition_number, \')\'), \', \')')}
               ELSE ${compression('MAX(\'DATA_COMPRESSION = \' + p.data_compression_desc)')} END AS compression,
            (SELECT CAST(e.value AS nvarchar(max)) FROM sys.extended_properties e
               WHERE e.class = 7 AND e.major_id = i.object_id AND e.minor_id = i.index_id AND e.name = N'MS_Description') AS comment
         FROM sys.indexes i
         LEFT JOIN sys.stats s ON s.object_id = i.object_id AND s.stats_id = i.index_id
         LEFT JOIN sys.data_spaces d ON d.data_space_id = i.data_space_id
         WHERE i.object_id = ${this._objectId(schema, view)} AND i.type > 0 AND i.is_hypothetical = 0
         ORDER BY i.index_id
      `);
      return rows;
   }

   async alterView ({ view }: { view: antares.AlterViewParams }) {
      const { schema, name } = view;
      const oldName = view.oldName || name;
      const definition = await this._moduleDefinition(schema, oldName);
      const create = (orAlter: boolean) => this._ddl.changeView(definition, view, orAlter) ?? this._ddl.createView(view, orAlter);

      const indexes = await this.getViewIndexes({ schema, view: oldName });
      if (indexes.length) {
         const isRenamed = oldName !== name;
         return await this._runModule(this._ddl.alterIndexedView({ schema, name, sql: create(!isRenamed), ...(isRenamed ? { oldName } : {}), indexes }));
      }

      return await this._alterModule(view.oldName, name,
         create,
         () => this._ddl.dropView({ schema: view.schema, view: view.oldName }));
   }

   async dropView (params: { schema: string; view: string }) {
      return await this.raw(this._ddl.dropView(params));
   }

   async getTriggerInformations ({ schema, trigger }: { schema: string; trigger: string }) {
      /* eslint-disable camelcase */
      interface TriggerRow {
         name: string;
         table_name: string;
         is_instead_of_trigger: boolean;
         is_disabled: boolean;
         definition: string;
         events: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<TriggerRow>>(`
         SELECT t.name, OBJECT_NAME(t.parent_id) AS table_name, t.is_instead_of_trigger, t.is_disabled,
            OBJECT_DEFINITION(t.object_id) AS definition,
            (SELECT STRING_AGG(te.type_desc, ',') FROM sys.trigger_events te WHERE te.object_id = t.object_id) AS events
         FROM sys.triggers t
         WHERE t.object_id = ${this._objectId(schema, trigger)}
      `);

      return rows.map(row => ({
         sql: moduleBody(row.definition),
         name: row.name,
         table: row.table_name,
         event: (row.events || '').split(',').filter(Boolean),
         activation: row.is_instead_of_trigger ? 'INSTEAD OF' : 'AFTER',
         enabled: !row.is_disabled
      }))[0];
   }

   async createTrigger (params: antares.CreateTriggerParams) {
      return await this._runModule(this._ddl.createTrigger(params));
   }

   async alterTrigger ({ trigger }: { trigger: antares.AlterTriggerParams }) {
      const { schema, name } = trigger;
      const oldName = trigger.oldName || name;
      const current = await this.getTriggerInformations({ schema, trigger: oldName });
      const definition = await this._moduleDefinition(schema, oldName);
      const { rows: orders } = await this.raw<antares.QueryResult<{ event: string; isFirst: boolean }>>(`
         SELECT type_desc AS event, is_first AS isFirst FROM sys.trigger_events
         WHERE object_id = ${this._objectId(schema, oldName)} AND (is_first = 1 OR is_last = 1)
      `);

      const result = await this._alterModule(trigger.oldName, name,
         orAlter => (current && this._ddl.changeTrigger(definition, current, trigger, orAlter)) ?? this._ddl.createTrigger(trigger, orAlter),
         () => [
            // The new one would be enabled
            ...(current && !current.enabled ? [this._ddl.disableTrigger({ schema, trigger: name, table: trigger.table })] : []),
            this._ddl.dropTrigger({ schema, trigger: oldName })
         ].join(';\n'));

      // Any change of a trigger takes its order away
      const kept = trigger.activation === 'INSTEAD OF' ? [] : orders.filter(({ event }) => [trigger.event].flat().includes(event));
      for (const { event, isFirst } of kept)
         await this.raw(this._ddl.triggerOrder({ schema, trigger: name, order: isFirst ? 'First' : 'Last', event }));
      return result;
   }

   /** Parameters of a procedure or function (parameter 0 is the return value of scalar functions) */
   private async _parameters (schema: string, name: string, header: ModuleHeader | null) {
      /* eslint-disable camelcase */
      interface ParameterRow {
         parameter_id: number;
         name: string;
         type: string;
         max_length: number;
         precision: number;
         scale: number;
         is_output: boolean;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<ParameterRow>>(`
         SELECT parameter_id, name, TYPE_NAME(user_type_id) AS type, max_length, precision, scale, is_output
         FROM sys.parameters WHERE object_id = ${this._objectId(schema, name)} ORDER BY parameter_id
      `);

      return rows.map(row => {
         const type = row.type.toUpperCase();
         const length = typeLength(row.type, row.max_length, row.precision, row.scale);
         // The catalog has neither the default values nor the types as they were declared
         const written = header?.parameters[row.parameter_id - 1];
         const isSameType = !written || written.declared.replace(/\s/g, '').toUpperCase() === `${type}${length ? `(${length})` : ''}`;
         return {
            id: row.parameter_id,
            param: {
               _antares_id: String(row.parameter_id),
               name: row.name.replace(/^@/, ''),
               type,
               length,
               context: row.is_output ? 'OUT' : 'IN',
               ...(written?.default !== undefined ? { default: written.default } : {}),
               ...(isSameType ? {} : { declared: { type, length, sql: written.declared } })
            }
         };
      });
   }

   /** Definition of a procedure or a function, with the places of its parts (null if it's encrypted) */
   private async _routineText (schema: string, name: string) {
      const definition = withLineFeeds(await this._moduleDefinition(schema, name) ?? '');
      return { definition, header: moduleHeader(definition) };
   }

   private async _moduleComment (schema: string, name: string) {
      const { rows } = await this.raw<antares.QueryResult<{ comment: string }>>(`
         SELECT CAST(value AS nvarchar(max)) AS comment FROM sys.extended_properties
         WHERE class = 1 AND major_id = ${this._objectId(schema, name)} AND minor_id = 0 AND name = N'MS_Description'
      `);
      return rows[0]?.comment ?? '';
   }

   async getRoutineInformations ({ schema, routine }: { schema: string; routine: string }) {
      const { definition, header } = await this._routineText(schema, routine);
      const parameters = (await this._parameters(schema, routine, header)).filter(({ id }) => id > 0).map(({ param }) => param);

      return {
         definer: '',
         parameters,
         name: routine,
         comment: await this._moduleComment(schema, routine),
         security: '',
         deterministic: null as null,
         dataAccess: null as null,
         sql: header ? definition.slice(header.body).trimEnd() : moduleBody(definition)
      };
   }

   /** The comment of a procedure/function is set after it is created */
   private async _setModuleComment (schema: string, name: string, objectType: string, comment?: string, replace = true) {
      if (comment == null || (!comment && !replace)) return;
      await this.raw(this._ddl.comment(schema, name, null, comment, replace, objectType));
   }

   async createRoutine (routine: antares.CreateRoutineParams) {
      const result = await this._runModule(this._ddl.createRoutine(routine));
      await this._setModuleComment(routine.schema, routine.name, 'PROCEDURE', routine.comment, false);
      return result;
   }

   async alterRoutine ({ routine }: { routine: antares.AlterRoutineParams }) {
      const oldName = routine.oldName || routine.name;
      const { definition, header } = await this._routineText(routine.schema, oldName);
      const parameters = (await this._parameters(routine.schema, oldName, header)).map(({ param }) => param);
      const result = await this._alterModule(routine.oldName, routine.name,
         orAlter => this._ddl.changeModule(definition, parameters, routine, orAlter) ?? this._ddl.createRoutine(routine, orAlter),
         () => this._ddl.dropRoutine({ schema: routine.schema, routine: routine.oldName }));
      await this._setModuleComment(routine.schema, routine.name, 'PROCEDURE', routine.comment);
      return result;
   }

   async dropRoutine (params: { schema: string; routine: string }) {
      return await this.raw(this._ddl.dropRoutine(params));
   }

   async getFunctionInformations ({ schema, func }: { schema: string; func: string }) {
      const { definition, header } = await this._routineText(schema, func);
      const { rows: [object] } = await this.raw<antares.QueryResult<{ type: string }>>(`SELECT RTRIM(type) AS type FROM sys.objects WHERE object_id = ${this._objectId(schema, func)}`);
      const all = await this._parameters(schema, func, header);
      const result = all.find(({ id }) => id === 0)?.param;
      const parameters = all.filter(({ id }) => id > 0).map(({ param }) => param);
      const type = object?.type;

      return {
         definer: '',
         parameters,
         name: func,
         comment: await this._moduleComment(schema, func),
         security: '',
         deterministic: null as null,
         dataAccess: null as null,
         // Table-valued: inline (IF) bodies follow AS, multi-statement (TF) ones keep their table variable
         returns: type === 'IF' || type === 'TF' ? 'TABLE' : result?.type ?? '',
         returnsLength: type === 'IF' || type === 'TF' ? '' : result?.length ?? '',
         sql: header ? definition.slice(type === 'TF' ? header.returns.start : header.body).trimEnd() : moduleBody(definition)
      };
   }

   async createFunction (func: antares.CreateFunctionParams) {
      const result = await this._runModule(this._ddl.createFunction(func));
      await this._setModuleComment(func.schema, func.name, 'FUNCTION', func.comment, false);
      return result;
   }

   async alterFunction ({ func }: { func: antares.AlterFunctionParams }) {
      const oldName = func.oldName || func.name;
      const { definition, header } = await this._routineText(func.schema, oldName);
      const all = await this._parameters(func.schema, oldName, header);
      const returned = all.find(({ id }) => id === 0)?.param;
      const parameters = all.filter(({ id }) => id > 0).map(({ param }) => param);
      const returns = { returns: returned?.type ?? 'TABLE', returnsLength: returned?.length ?? '' };
      const result = await this._alterModule(func.oldName, func.name,
         orAlter => this._ddl.changeModule(definition, parameters, func, orAlter, returns) ?? this._ddl.createFunction(func, orAlter),
         () => this._ddl.dropFunction({ schema: func.schema, func: func.oldName }));
      await this._setModuleComment(func.schema, func.name, 'FUNCTION', func.comment);
      return result;
   }

   async dropFunction (params: { schema: string; func: string }) {
      return await this.raw(this._ddl.dropFunction(params));
   }

   async dropTrigger (params: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.dropTrigger(params));
   }

   private async _triggerTable (schema: string, trigger: string) {
      const { rows } = await this.raw<antares.QueryResult<{ table: string }>>(`SELECT OBJECT_NAME(parent_id) AS [table] FROM sys.triggers WHERE object_id = ${this._objectId(schema, trigger)}`);
      if (!rows.length) throw new Error(`Trigger not found: ${schema}.${trigger}`);
      return rows[0].table;
   }

   async enableTrigger ({ schema, trigger }: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.enableTrigger({ schema, trigger, table: await this._triggerTable(schema, trigger) }));
   }

   async disableTrigger ({ schema, trigger }: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.disableTrigger({ schema, trigger, table: await this._triggerTable(schema, trigger) }));
   }

   async getProcesses () {
      /* eslint-disable camelcase */
      interface ProcessRow {
         session_id: number;
         login_name: string;
         host_name: string;
         database_name: string;
         program_name: string;
         elapsed: number;
         status: string;
         query: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<ProcessRow>>(`
         SELECT s.session_id, s.login_name, s.host_name, DB_NAME(s.database_id) AS database_name, s.program_name,
            DATEDIFF(SECOND, COALESCE(r.start_time, s.last_request_start_time), GETDATE()) AS elapsed,
            COALESCE(r.status, s.status) AS status, t.text AS query
         FROM sys.dm_exec_sessions s
         LEFT JOIN sys.dm_exec_requests r ON r.session_id = s.session_id
         OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) t
         WHERE s.is_user_process = 1
         ORDER BY s.session_id
      `);

      return rows.map(row => ({
         id: row.session_id,
         user: row.login_name,
         host: row.host_name,
         database: row.database_name,
         application: row.program_name,
         time: row.elapsed,
         state: row.status,
         info: row.query
      }));
   }

   async killProcess (id: number) {
      return await this.raw(this._ddl.killProcess(id));
   }

   async killTabQuery (tabUid: string) {
      this._connections.cancel(tabUid);
   }

   async commitTab (tabUid: string) {
      await this._connections.commitTab(tabUid);
   }

   async rollbackTab (tabUid: string) {
      await this._connections.rollbackTab(tabUid);
   }

   async isTabInTransaction (tabUid: string) {
      return this._connections.isInTransaction(tabUid);
   }

   destroyConnectionToCommit (tabUid: string) {
      this._connections.closeTab(tabUid);
   }

   /** Source table and column of each column of the first result set of a batch (empty if it can't be described) */
   private async _describe (pool: sql.ConnectionPool, batch: string): Promise<DescribedColumn[]> {
      try {
         const res = await pool.request()
            .input('tsql', sql.NVarChar(sql.MAX), batch)
            // eslint-disable-next-line camelcase
            .query<DescribedColumn & { is_hidden: boolean }>('EXEC sp_describe_first_result_set @tsql, NULL, 1');
         return res.recordset.filter(column => !column.is_hidden);
      }
      catch {
         return [];
      }
   }

   /** Merges the table metadata (columns, keys) into the fields of a result set and returns its foreign keys */
   private async _addDetails (fields: ResultField[]): Promise<{ fields: ResultField[]; keys: antares.QueryForeign[] }> {
      const tables = fields
         .filter(field => field.schema && field.orgTable)
         .map(field => ({ schema: field.schema, table: field.orgTable }))
         .filter((val, i, arr) => arr.findIndex(el => el.schema === val.schema && el.table === val.table) === i);
      let keys: antares.QueryForeign[] = [];

      for (const ref of tables) {
         const columns = await this.getTableColumns(ref);
         const indexes = await this.getTableIndexes(ref);
         const foreigns = await this.getKeyUsage(ref) as antares.QueryForeign[];
         keys = [...keys, ...foreigns];

         fields = fields.map(field => {
            if (field.schema !== ref.schema || field.orgTable !== ref.table) return field;

            const detailed = columns.find(column => column.name === field.orgName);

            if (detailed) {
               const length = detailed.numPrecision || detailed.charLength || detailed.datePrecision || null;
               field = { ...field, ...detailed, name: field.name, alias: field.alias, schema: field.schema, table: field.table, length };
            }
            return { ...field, ...columnKeys(field.orgName, indexes, foreigns) };
         });
      }

      return { fields, keys };
   }

   /**
    * request.batch() keeping at most `maxRows` rows of each result set (`truncatedSets` gets the indexes of the cut ones).
    * The rows beyond are streamed and discarded: cancelling would skip the statements after the SELECT in the batch
    */
   private async _batchLimited (request: sql.Request, batch: string, maxRows: number, truncatedSets: Set<number>) {
      const recordsets: unknown[][][] = [];
      const columns: unknown[] = [];
      let rowsAffected: number[] = [];
      let error: Error;

      request.stream = true;
      request.on('recordset', (recordsetColumns: unknown) => {
         recordsets.push([]);
         columns.push(recordsetColumns);
      });
      request.on('row', (row: unknown[]) => {
         const recordset = recordsets[recordsets.length - 1];
         if (recordset.length < maxRows)
            recordset.push(row);
         else
            truncatedSets.add(recordsets.length - 1);
      });
      request.on('error', (err: Error) => {
         error ??= err;
      });
      request.on('done', (result: { rowsAffected: number[] }) => {
         rowsAffected = result.rowsAffected ?? [];
      });

      // In stream mode errors are emitted, not thrown
      await request.batch(batch);
      if (error) throw error;

      return { recordsets, columns, rowsAffected };
   }

   async raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      const { scripts } = this._connections;
      const params = { autocommit: true, ...args };
      const { tabUid } = params;
      const starts = params.autocommit && !!tabUid && startsTransaction(params.split === false ? [sql] : this._querySplitter(sql, 'mssql'), 'mssql');
      return scripts.run(tabUid, starts, () => this._raw<T>(sql, args), {
         isOpen: () => this._connections.isScriptOpen(tabUid),
         close: () => this._connections.closeTab(tabUid)
      });
   }

   hasOpenTransaction (tabUid: string) {
      return this._connections.scripts.has(tabUid);
   }

   private async _raw<T = antares.QueryResult> (query: string, args?: antares.QueryParams) {
      this._logger({ cUid: this._cUid, content: args?.logContent ?? query, level: 'query' });

      args = {
         nest: false,
         details: false,
         split: true,
         comments: true,
         autocommit: true,
         ...args
      };

      if (!args.comments)
         query = removeOuterComments(query, 'mssql');

      // T-SQL is split into batches on GO lines: a batch can return several result sets
      const batches = args.split ? this._querySplitter(query, 'mssql') : [query];
      const resultsArr: antares.QueryResult[] = [];
      // The pool can give a connection to each batch: a transaction needs always the same one. Closing it undoes what was not committed
      const session = args.autocommit && !args.tabUid && batches.length > 1 && batches.some(batch => /\bBEGIN\s+TRAN/i.test(batch)) ? await this._connections.createConnection() : null;
      const lease = await this._connections.acquire(args);
      const pool = session ?? lease.connection;

      // Statements of the script, to tell where it stopped if one fails
      const statementCount = batches.filter(statement => statement.trim()).length;
      let statementIndex = 0;

      try {
         for (const batch of batches) {
            if (!batch.trim()) continue;
            statementIndex++;

            const request = pool.request();
            request.arrayRowMode = true;
            this._connections.track(args.tabUid, request);

            const timeStart = Date.now();
            // A batch (not sp_executesql): #temp tables, SET options and USE outlive the request
            const truncatedSets = new Set<number>();
            const res = (await (args.maxRows
               ? this._batchLimited(request, batch, args.maxRows, truncatedSets)
               : request.batch(batch)
            ).catch(failedStatement(batch, statementIndex, statementCount, resultsArr, { client: 'mssql', hints: sqlServerErrorHints }))) as unknown as sql.IResult<unknown[]> & { columns?: sql.IColumnMetadata[][] };
            const duration = Date.now() - timeStart;

            if (!res.recordsets?.length) {
               const affectedRows = (res.rowsAffected ?? []).reduce((acc, curr) => acc + curr, 0);
               resultsArr.push({ rows: [], report: { affectedRows }, fields: [], keys: [], duration });
               continue;
            }

            const recordsets = res.recordsets as unknown as unknown[][][];
            const described = args.details || args.nest ? await this._describe(pool, batch) : [];

            for (const [i, recordset] of recordsets.entries()) {
               const metadata = (res.columns?.[i] ?? (recordset as unknown as { columns: sql.IColumnMetadata[] }).columns ?? []) as unknown as sql.IColumnMetadata[keyof sql.IColumnMetadata][];
               const columns: ResultColumn[] = metadata.map(column => ({
                  name: column.name,
                  type: (column.type as unknown as { declaration: string })?.declaration ?? '',
                  length: column.length,
                  precision: column.precision,
                  scale: column.scale
               }));
               // Only the first result set is described
               const sources = i === 0 && described.length === columns.length ? described : [];
               const prefixes = args.nest ? columns.map((_c, n) => sources[n]?.source_table ? `${sources[n].source_table}.` : '') : [];
               const aliases = uniqueColumnNames(columns.map(column => column.name || NO_COLUMN_NAME), prefixes);

               let fields: ResultField[] = columns.map((column, n) => {
                  const source = sources[n];
                  return {
                     name: column.name || aliases[n],
                     alias: aliases[n],
                     orgName: source?.source_column ?? column.name,
                     schema: source?.source_schema ?? args.schema ?? this._schema,
                     table: source?.source_table ?? null,
                     tableAlias: source?.source_table ?? null,
                     orgTable: source?.source_table ?? null,
                     // tedious reports MAX lengths as 65535
                     type: typeName(column.type, column.length === 65535 ? -1 : column.length),
                     length: resultLength(column),
                     key: undefined as string
                  };
               });

               let keys: antares.QueryForeign[] = [];
               if (args.details && sources.length)
                  ({ fields, keys } = await this._addDetails(fields));

               const rows = recordset.map(row => convertRow(row, columns));
               resultsArr.push({
                  rows: arrayRowsToObjects(rows, aliases.map((alias, n) => `${prefixes[n] ?? ''}${alias}`)),
                  report: null,
                  fields: fields as antares.TableField[],
                  keys,
                  duration: i === 0 ? duration : 0,
                  ...(truncatedSets.has(i) ? { truncated: true } : {})
               });
            }
         }
      }
      catch (err) {
         // Left open by a procedure on a shared connection, that is closed with it
         throw !session && pool === this._connections.main && (err as sql.RequestError)?.number === 266 ? withRollbackNote(err) : err;
      }
      finally {
         lease.release();
         await session?.close();
      }

      const result = resultsArr.length === 1 ? resultsArr[0] : resultsArr;
      return result as unknown as T;
   }

   /**
    * Plan of a query: SET SHOWPLAN_XML (estimated) or SET STATISTICS XML (the query runs). The option holds for the
    * session, so it is asked on the connection of a manual-commit tab (its #temp tables and transaction are seen),
    * else on a connection of its own, closed afterwards: never on one the pool gives to other queries.
    */
   async explainQuery ({ query, tabUid, autocommit, analyze }: ExplainParams): Promise<QueryPlan> {
      this._logger({ cUid: this._cUid, content: query, level: 'query' });
      const statement = query.trim().replace(/;\s*$/, '');
      const inTab = !!tabUid && autocommit === false;
      const lease = inTab ? await this._connections.acquire({ tabUid, autocommit: false }) : null;
      const pool = lease ? lease.connection : await this._connections.createConnection();
      const option = analyze ? 'STATISTICS XML' : 'SHOWPLAN_XML';

      try {
         await pool.request().batch(`SET ${option} ON`); // Alone in its batch, as SQL Server wants
         try {
            return parseSQLServerPlan(await this._showplan(pool, statement, tabUid));
         }
         finally {
            await pool.request().batch(`SET ${option} OFF`).catch(() => {
               // Left on, the tab would get plans instead of results: its connection is closed
               if (inTab) this._connections.closeTab(tabUid);
            });
         }
      }
      finally {
         if (lease) lease.release();
         else pool.close().catch((): null => null);
      }
   }

   /** The XML of the plan among the result sets of the batch: with STATISTICS XML the rows of the query are skipped */
   private _showplan (pool: sql.ConnectionPool, statement: string, tabUid: string) {
      return new Promise<string>((resolve, reject) => {
         const request = pool.request();
         request.stream = true;
         this._connections.track(tabUid, request);
         let isPlan = false;
         let plan: string = null;
         let error: Error = null;

         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         request.on('recordset', (columns: any) => {
            const names = Object.keys(columns ?? {});
            isPlan = names.length === 1 && /XML Showplan/i.test(names[0]);
         });
         request.on('row', (row: Record<string, unknown>) => {
            if (!isPlan) return;
            const value = Object.values(row)[0];
            if (typeof value === 'string') plan = value; // The last statement is the one asked
         });
         request.on('error', (err: Error) => {
            error ??= err;
         });
         request.batch(statement).then(() => {
            if (error) reject(error);
            else if (!plan) reject(new Error('SQL Server gave no plan for this query'));
            else resolve(plan);
         }, (err: Error) => reject(error ?? err));
      });
   }

   /** Rows of the first result set of the batch; the driver pauses while the caller writes the blocks */
   async * streamRows ({ query, ...args }: { query: string } & antares.QueryParams): AsyncGenerator<RowsBatch> {
      this._logger({ cUid: this._cUid, content: query, level: 'query' });
      args = { autocommit: true, ...args };
      const lease = await this._connections.acquire(args);
      const request = lease.connection.request();
      request.arrayRowMode = true;
      request.stream = true;
      this._connections.track(args.tabUid, request);

      let columns: ResultColumn[] = [];
      let sets = 0;
      const queue: unknown[][] = [];
      let ended = false;
      let error: Error = null;
      let wake: () => void = null;
      const notify = () => {
         wake?.();
         wake = null;
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      request.on('recordset', (metadata: any) => {
         if (++sets > 1) return;
         columns = (Array.isArray(metadata) ? metadata : Object.values(metadata ?? {})).map(column => ({
            name: column.name,
            type: column.type?.declaration ?? '',
            length: column.length,
            precision: column.precision,
            scale: column.scale
         }));
      });
      request.on('row', (row: unknown[]) => {
         if (sets !== 1) return;
         queue.push(convertRow(row, columns));
         if (queue.length >= STREAM_BATCH_SIZE * 2) request.pause();
         notify();
      });
      request.on('error', (err: Error) => {
         error ??= err;
         notify();
      });
      // In stream mode errors are emitted, and the promise settles at the end
      request.batch(query).then(() => {
         ended = true;
         notify();
      }, (err: Error) => {
         error ??= err;
         ended = true;
         notify();
      });

      // tedious reports MAX lengths as 65535
      const fields = () => columns.map(column => ({
         name: column.name || NO_COLUMN_NAME,
         type: typeName(column.type, column.length === 65535 ? -1 : column.length),
         length: resultLength(column)
      }));

      try {
         let hasRows = false;
         while (true) {
            if (error) throw error;
            if (queue.length >= STREAM_BATCH_SIZE || (ended && queue.length)) {
               const rows = queue.splice(0, STREAM_BATCH_SIZE);
               request.resume();
               hasRows = true;
               yield { fields: fields(), rows };
               continue;
            }
            if (ended) break;
            await new Promise<void>(resolve => {
               wake = resolve;
            });
         }
         if (!hasRows) yield { fields: fields(), rows: [] };
      }
      finally {
         if (!ended) request.cancel();
         lease.release();
      }
   }
}
