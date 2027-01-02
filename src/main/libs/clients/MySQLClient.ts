import { detectClient } from 'common/customizations/resolve';
import * as antares from 'common/interfaces/antares';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { parseMySQLJsonPlan } from 'common/libs/explain/mysql';
import { parseMySQLTreePlan } from 'common/libs/explain/mysqlTree';
import { onlyReads } from 'common/libs/sqlStatementSummary';
import { removeOuterComments } from 'common/libs/sqlUtils';
import { columnKeys, TableIndexRow } from 'common/libs/tableIndexes';
import * as mysql from 'mysql2/promise';

import EncodingToCharset = require('../../../../node_modules/mysql2/lib/constants/encoding_charset.js');
import { batchRows, STREAM_BATCH_SIZE } from '../db/core/batchRows';
import { CancelQueriesCapability, DatabaseClient, DatabaseCollationCapability, DbConfigCapability, ExplainCapability, FunctionsCapability, RoutinesCapability, RowsBatch, SchedulersCapability, SchemaIdentityCapability, SchemasCapability, StreamRowsCapability, StrictWritesCapability, TableCheckCapability, TableDdlCapability, TableTransactionsCapability, UsersCapability } from '../db/core/contracts';
import { arrayRowsToObjects, uniqueColumnNames } from '../db/core/resultRows';
import { failedStatement } from '../db/core/scriptError';
import { startsTransaction, withRollbackNote } from '../db/core/scriptTransactions';
import { maskSecrets } from '../db/core/users';
import { whileConnected } from '../db/core/whileConnected';
import { MySQLConnection, MySQLConnections, MySQLParams } from '../db/engines/mysql/MySQLConnections';
import { MySQLDdl } from '../db/engines/mysql/MySQLDdl';
import { MariaDBDialect, MySQLDialect } from '../db/engines/mysql/MySQLDialect';
import { ColumnRow, mapColumn, mergeMySQLVariables, mysqlErrorHints, parameterLength, parseCreateTableColumns, parseEvent, parseReturnType, parseRoutine, parseTrigger, parseViewAlgorithm, ShowVariablesRow, vectorToText } from '../db/engines/mysql/MySQLParsers';
import { MySQLUsers } from '../db/engines/mysql/MySQLUsers';
import { exactValues } from '../db/engines/mysql/MySQLValues';
import { BaseClient } from './BaseClient';
EncodingToCharset.utf8mb3 = 192; // To fix https://github.com/sidorares/node-mysql2/issues/1398 until not included in mysql2

/** Number of the `binary` character set: the driver gives the values that have it as bytes */
const BINARY_CHARSET = 63;

export class MySQLClient extends BaseClient implements DatabaseClient, SchemasCapability, DatabaseCollationCapability, DbConfigCapability, CancelQueriesCapability, TableCheckCapability, TableDdlCapability, RoutinesCapability, FunctionsCapability, SchedulersCapability, UsersCapability, ExplainCapability, StreamRowsCapability, TableTransactionsCapability, StrictWritesCapability, SchemaIdentityCapability {
   protected readonly _ddl = new MySQLDdl();
   // Not readonly: they follow the server when it turns out to be the other engine (_onServerVersion)
   protected _dialect = this._client === 'maria' ? new MariaDBDialect() : new MySQLDialect();
   private _users = new MySQLUsers(this._dialect, this._client === 'maria');
   private _schema?: string;
   private readonly _connections: MySQLConnections;
   _params: MySQLParams;

   private types: Record<number, string> = {
      0: 'DECIMAL',
      1: 'TINYINT',
      2: 'SMALLINT',
      3: 'INT',
      4: 'FLOAT',
      5: 'DOUBLE',
      6: 'NULL',
      7: 'TIMESTAMP',
      8: 'BIGINT',
      9: 'MEDIUMINT',
      10: 'DATE',
      11: 'TIME',
      12: 'DATETIME',
      13: 'YEAR',
      14: 'NEWDATE',
      15: 'VARCHAR',
      16: 'BIT',
      17: 'TIMESTAMP2',
      18: 'DATETIME2',
      19: 'TIME2',
      242: 'VECTOR', // MySQL 9 (MariaDB sends vectors as VARBINARY: recognized by the column details)
      245: 'JSON',
      246: 'NEWDECIMAL',
      247: 'ENUM',
      248: 'SET',
      249: 'TINYBLOB',
      250: 'MEDIUMBLOB',
      251: 'LONGBLOB',
      252: 'BLOB',
      253: 'VARCHAR',
      254: 'CHAR',
      255: 'GEOMETRY'
   }

   constructor (args: antares.ClientParams) {
      super(args);

      this._schema = null;
      this._connections = new MySQLConnections(this._params, this._poolSize);
   }

   private _getType (field: mysql.FieldPacket & { columnType?: number; columnLength?: number; characterSet?: number; extendedFormat?: string }) {
      let name = this.types[field.columnType];
      let length = field.columnLength;

      if (['DATE', 'TIME', 'YEAR', 'DATETIME', 'TIMESTAMP'].includes(name))
         length = field.decimals;

      // The protocol has the same types for texts and bytes: only the character set tells them, as the driver does for the values
      const isBinary = field.characterSet === BINARY_CHARSET;

      if (isBinary) {
         if (name === 'CHAR')
            name = 'BINARY';
         else if (name === 'VARCHAR')
            name = 'VARBINARY';
      }

      if (name === 'BLOB') { // Any size: the one of a column is told by its length, in bytes (3 or 4 for each character of a text)
         switch (length) {
            case 255:
            case 765:
            case 1020:
               name = 'TINYBLOB';
               break;
            case 16777215:
            case 50331645:
            case 67108860:
               name = 'MEDIUMBLOB';
               break;
            case 4294967295:
               name = 'LONGBLOB';
               break;
         }
      }

      if (!isBinary && name?.endsWith('BLOB'))
         name = name.replace('BLOB', 'TEXT');

      if (field.extendedFormat === 'json') name = 'JSON'; // MariaDB

      return { name, length };
   }

   /** Quoted identifier (embedded backticks doubled): object names come from the server */
   private _id (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   /** String literal */
   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   getTypeInfo (type: string): antares.TypeInformations {
      return this._ddl.getTypeInfo(type);
   }

   /** A MySQL connection can point to MariaDB and vice versa: the server decides the dialect */
   protected _onServerVersion (version: antares.ServerVersion) {
      const client = detectClient(this._client, version);
      if (client === this._client) return;

      this._client = client;
      this._dialect = client === 'maria' ? new MariaDBDialect() : new MySQLDialect();
      this._users = new MySQLUsers(this._dialect, client === 'maria');
   }

   getDbConfig () {
      return this._connections.getDbConfig();
   }

   connect () {
      return this._connections.connect();
   }

   ping () {
      return this.select('1+1').run();
   }

   destroy () {
      this._connections.destroy();
   }

   getSingleConnection () {
      return this._connections.createConnection();
   }

   getConnectionPool () {
      return this._connections.createPool();
   }

   /** Connection for a query (used by the exporter to stream rows: release it when done) */
   async getConnection (args?: antares.QueryParams) {
      return (await this._connections.acquire(args)).connection;
   }

   use (schema: string) {
      this._schema = schema;
      return this.raw(`USE ${this._id(schema)}`);
   }

   async getStructure (schemas: Set<string>) {
      /* eslint-disable camelcase */
      interface ShowTableResult {
         TABLE_SCHEMA?: string;
         TABLE_NAME: string;
         TABLE_TYPE: string;
         TABLE_ROWS: number;
         ENGINE: string;
         DATA_LENGTH: number;
         INDEX_LENGTH: number;
         TABLE_COLLATION: string;
         TABLE_COMMENT: string;
      }

      interface ShowTriggersResult {
         Db?: string;
         Trigger: string;
         Event: string;
         Table: string;
         Statement: string;
         Timing: string;
         Created: Date;
         sql_mode: string;
         Definer: string;
         character_set_client: string;
         collation_connection: string;
         'Database Collation': string;
      }
      /* eslint-enable camelcase */

      const { rows: databases } = await this.raw<antares.QueryResult<{ Database: string}>>('SHOW DATABASES');

      let filteredDatabases = databases;

      if (this._params.schema)
         filteredDatabases = filteredDatabases.filter(db => db.Database === this._params.schema);

      /* eslint-disable @typescript-eslint/no-explicit-any */
      let functions: any[] = [];
      let procedures: any[] = [];
      let schedulers: any[] = [];
      /* eslint-enable @typescript-eslint/no-explicit-any */

      // Only the routines/events of the requested schemas
      const schemaList = [...schemas].map(schema => this._dialect.quoteString(schema)).join(', ');

      if (schemaList) {
         try {
            const { rows: functionRows } = await this.raw(`SHOW FUNCTION STATUS WHERE \`Db\` IN (${schemaList})`);
            const { rows: procedureRows } = await this.raw(`SHOW PROCEDURE STATUS WHERE \`Db\` IN (${schemaList})`);
            functions = functionRows;
            procedures = procedureRows;
         }
         catch (err) {
            this._logger({ content: err.sqlMessage, cUid: this._cUid, level: 'error' });
         }

         try { // Avoid exception with event_scheduler DISABLED with MariaDB 10
            const { rows } = await this.raw(`SELECT *, EVENT_SCHEMA AS \`Db\`, EVENT_NAME AS \`Name\` FROM information_schema.\`EVENTS\` WHERE EVENT_SCHEMA IN (${schemaList})`);
            schedulers = rows;
         }
         catch (err) {
            console.log(err);
         }
      }

      const tablesArr: ShowTableResult[] = [];
      const triggersArr: ShowTriggersResult[] = [];

      const showTableSize = !!this._params.showTableSize;

      for (const db of filteredDatabases) {
         if (!schemas.has(db.Database)) continue;

         if (showTableSize) {
            let { rows: tables } = await this.raw<antares.QueryResult<ShowTableResult>>(`
               SELECT
                  TABLE_NAME,
                  TABLE_TYPE,
                  ENGINE,
                  DATA_LENGTH,
                  INDEX_LENGTH,
                  TABLE_COMMENT,
                  TABLE_COLLATION, 
                  CREATE_TIME,
                  UPDATE_TIME
               FROM information_schema.TABLES
               WHERE TABLE_SCHEMA = ${this._str(db.Database)}
               ORDER BY TABLE_NAME
            `);

            if (tables.length) {
               tables = tables.map(table => {
                  table.TABLE_SCHEMA = db.Database;
                  return table;
               });
               tablesArr.push(...tables);
            }
         }
         else {
            let { rows: tables } = await this.raw<antares.QueryResult<ShowTableResult>>(`SHOW FULL TABLES FROM ${this._id(db.Database)}`);

            if (tables.length) {
               tables = tables.map(table => {
                  const [name, type] = Object.values(table);
                  table.TABLE_SCHEMA = db.Database;
                  table.TABLE_NAME = name;
                  table.TABLE_TYPE = type;
                  return table;
               });
               tablesArr.push(...tables);
            }
         }

         let { rows: triggers } = await this.raw<antares.QueryResult<ShowTriggersResult>>(`SHOW TRIGGERS FROM ${this._id(db.Database)}`);
         if (triggers.length) {
            triggers = triggers.map(trigger => {
               trigger.Db = db.Database;
               return trigger;
            });
            triggersArr.push(...triggers);
         }
      }

      return filteredDatabases.map(db => {
         if (schemas.has(db.Database)) {
            // TABLES
            const remappedTables: antares.TableInfos[] = tablesArr.filter(table => table.TABLE_SCHEMA === db.Database).map(table => {
               let tableType;
               switch (table.TABLE_TYPE) {
                  case 'VIEW':
                     tableType = 'view';
                     break;
                  default:
                     tableType = 'table';
                     break;
               }

               const tableSize = Number(table.DATA_LENGTH) + Number(table.INDEX_LENGTH);

               return {
                  name: table.TABLE_NAME,
                  type: tableType,
                  rows: table.TABLE_ROWS,
                  engine: table.ENGINE,
                  comment: table.TABLE_COMMENT,
                  size: tableSize,
                  collation: table.TABLE_COLLATION
               };
            });

            // PROCEDURES
            const remappedProcedures: antares.RoutineInfos[] = procedures.filter(procedure => procedure.Db === db.Database).map(procedure => {
               return {
                  name: procedure.Name,
                  type: procedure.Type,
                  definer: procedure.Definer,
                  created: procedure.Created,
                  updated: procedure.Modified,
                  comment: procedure.Comment,
                  charset: procedure.character_set_client,
                  security: procedure.Security_type
               };
            });

            // FUNCTIONS
            const remappedFunctions: antares.FunctionInfos[] = functions.filter(func => func.Db === db.Database).map(func => {
               return {
                  name: func.Name,
                  type: func.Type,
                  definer: func.Definer,
                  created: func.Created,
                  updated: func.Modified,
                  comment: func.Comment,
                  charset: func.character_set_client,
                  security: func.Security_type
               };
            });

            // SCHEDULERS
            const remappedSchedulers: antares.EventInfos[] = schedulers.filter(scheduler => scheduler.Db === db.Database).map(scheduler => {
               return {
                  name: scheduler.EVENT_NAME,
                  schema: scheduler.Db,
                  sql: scheduler.EVENT_DEFINITION,
                  execution: scheduler.EVENT_TYPE === 'RECURRING' ? 'EVERY' : 'ONCE',
                  definer: scheduler.DEFINER,
                  starts: scheduler.STARTS,
                  ends: scheduler.ENDS,
                  state: scheduler.STATUS === 'ENABLED' ? 'ENABLE' : scheduler.STATE === 'DISABLED' ? 'DISABLE' : 'DISABLE ON SLAVE',
                  enabled: scheduler.STATUS === 'ENABLED',
                  at: scheduler.EXECUTE_AT,
                  every: [scheduler.INTERVAL_FIELD, scheduler.INTERVAL_VALUE],
                  preserve: scheduler.ON_COMPLETION.includes('PRESERVE'),
                  comment: scheduler.EVENT_COMMENT
               };
            });

            // TRIGGERS
            const remappedTriggers: antares.TriggerInfos[] = triggersArr.filter(trigger => trigger.Db === db.Database).map(trigger => {
               return {
                  name: trigger.Trigger,
                  statement: trigger.Statement,
                  timing: trigger.Timing,
                  definer: trigger.Definer,
                  event: trigger.Event,
                  table: trigger.Table,
                  sqlMode: trigger.sql_mode,
                  created: trigger.Created,
                  charset: trigger.character_set_client
               };
            });

            return {
               name: db.Database,
               size: remappedTables.reduce((total, { size }) => total + (Number(size) || 0), 0),
               tables: remappedTables,
               functions: remappedFunctions,
               procedures: remappedProcedures,
               triggers: remappedTriggers,
               schedulers: remappedSchedulers
            };
         }
         else {
            return {
               name: db.Database,
               size: 0,
               tables: [],
               functions: [],
               procedures: [],
               triggers: [],
               schedulers: []
            };
         }
      });
   }

   async getTableColumns ({ schema, table }: { schema: string; table: string }) {
      interface CreateTableResult {
         'Create Table'?: string;
         Table: string;
      }

      const { rows } = await this
         .select('*')
         .schema('information_schema')
         .from('COLUMNS')
         .where({ TABLE_SCHEMA: `= ${this._str(schema)}`, TABLE_NAME: `= ${this._str(table)}` })
         .orderBy({ ORDINAL_POSITION: 'ASC' })
         .run<ColumnRow>();

      let fields: CreateTableResult[] = [];
      try {
         const { rows } = await this.raw<antares.QueryResult<CreateTableResult>>(`SHOW CREATE TABLE ${this._id(schema)}.${this._id(table)}`);
         fields = rows;
      }
      catch (_) {}

      const createColumns = parseCreateTableColumns(fields[0]?.['Create Table']);

      return rows.map(field => mapColumn(field, createColumns));
   }

   async getTableApproximateCount ({ schema, table }: { schema: string; table: string }): Promise<number> {
      const { rows } = await this.raw(`SELECT table_rows "count" FROM information_schema.tables WHERE table_name = ${this._str(table)} AND table_schema = ${this._str(schema)}`);

      // BIGINT UNSIGNED: the driver returns it as a string
      return rows.length ? Number(rows[0].count) || 0 : 0;
   }

   async getTableChecks ({ schema, table }: { schema: string; table: string }): Promise<antares.TableCheck[] | false> {
      // No CHECK_CONSTRAINTS (MySQL < 8.0.16, MariaDB < 10.2): checks not supported
      const { rows: checkColumns } = await this.raw<antares.QueryResult<{ name: string }>>(`
         SELECT COLUMN_NAME AS name
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = 'information_schema' AND TABLE_NAME = 'CHECK_CONSTRAINTS'
      `);

      if (!checkColumns.length)
         return false;

      const schemaLiteral = this._dialect.quoteString(schema);
      const tableLiteral = this._dialect.quoteString(table);

      // MariaDB check names are unique only in their table: CHECK_CONSTRAINTS has a TABLE_NAME column.
      // MySQL ones are unique in the schema and the table comes from TABLE_CONSTRAINTS
      const hasColumn = (name: string) => checkColumns.some(row => row.name.toUpperCase() === name);
      // MariaDB 10.5.10+: column-level checks (e.g. json_valid of JSON columns) belong to the column definition
      const tableLevel = hasColumn('LEVEL') ? ' AND LEVEL = \'Table\'' : '';
      const { rows } = await this.raw(hasColumn('TABLE_NAME')
         ? `
            SELECT CONSTRAINT_NAME AS name, CHECK_CLAUSE AS clause
            FROM information_schema.CHECK_CONSTRAINTS
            WHERE CONSTRAINT_SCHEMA = ${schemaLiteral} AND TABLE_NAME = ${tableLiteral}${tableLevel}
         `
         : `
            SELECT cc.CONSTRAINT_NAME AS name, cc.CHECK_CLAUSE AS clause
            FROM information_schema.CHECK_CONSTRAINTS cc
            JOIN information_schema.TABLE_CONSTRAINTS tc
               ON tc.CONSTRAINT_SCHEMA = cc.CONSTRAINT_SCHEMA AND tc.CONSTRAINT_NAME = cc.CONSTRAINT_NAME
            WHERE tc.TABLE_SCHEMA = ${schemaLiteral} AND tc.TABLE_NAME = ${tableLiteral} AND tc.CONSTRAINT_TYPE = 'CHECK'
         `);

      return rows.map(row => ({ name: row.name, clause: row.clause }));
   }

   async getTableOptions ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface TableOptionsResult {
         Name: string;
         Rows: string;
         Create_time: string;
         Update_time: string;
         Engine: string;
         Data_length: number;
         Index_length: number;
         Auto_increment: string;
         Collation: string;
         Comment: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<TableOptionsResult>>(`SHOW TABLE STATUS FROM ${this._id(schema)} WHERE Name = ${this._str(table)}`);

      if (rows.length) {
         let tableType;
         switch (rows[0].Comment) {
            case 'VIEW':
               tableType = 'view';
               break;
            default:
               tableType = 'table';
               break;
         }

         return {
            name: rows[0].Name,
            type: tableType,
            rows: rows[0].Rows,
            created: rows[0].Create_time,
            updated: rows[0].Update_time,
            engine: rows[0].Engine,
            comment: rows[0].Comment,
            size: rows[0].Data_length + rows[0].Index_length,
            autoIncrement: rows[0].Auto_increment,
            collation: rows[0].Collation
         };
      }
      return {};
   }

   async hasTransactions ({ schema, table }: { schema: string; table: string }) {
      const { rows } = await this.raw<antares.QueryResult<{ TRANSACTIONS: string }>>(`
         SELECT e.TRANSACTIONS
         FROM information_schema.TABLES t
         JOIN information_schema.ENGINES e ON e.ENGINE = t.ENGINE
         WHERE t.TABLE_SCHEMA = ${this._str(schema)} AND t.TABLE_NAME = ${this._str(table)}
      `);
      return rows[0]?.TRANSACTIONS !== 'NO';
   }

   /** STRICT_TRANS_TABLES, the default, is not enough: without transactions (MyISAM) only the first row of an INSERT is checked */
   async useStrictWrites (tabUid: string) {
      await this.raw('SET SESSION sql_mode = CONCAT(@@SESSION.sql_mode, \',STRICT_ALL_TABLES\')', { tabUid, autocommit: false, split: false });
   }

   async getTableIndexes ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface ShowIntexesResult {
         Non_unique: number;
         Column_name: string;
         Index_type: string;
         Key_name: string;
         Cardinality: number;
         Comment: string;
         Index_comment: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<ShowIntexesResult>>(`SHOW INDEXES FROM ${this._id(table)} FROM ${this._id(schema)}`);

      return rows.map(row => {
         return {
            unique: !Number(row.Non_unique),
            name: row.Key_name,
            column: row.Column_name,
            indexType: row.Index_type,
            type: row.Key_name === 'PRIMARY' ? 'PRIMARY' : !Number(row.Non_unique) ? 'UNIQUE' : row.Index_type === 'FULLTEXT' ? 'FULLTEXT' : 'INDEX',
            cardinality: row.Cardinality,
            comment: row.Comment,
            indexComment: row.Index_comment
         };
      });
   }

   async getTableDll ({ schema, table }: { schema: string; table: string }) {
      const { rows } = await this.raw<antares.QueryResult<{
         'Create Table'?: string;
         Table: string;
      }>>(`SHOW CREATE TABLE ${this._id(schema)}.${this._id(table)}`);

      if (rows.length)
         return rows[0]['Create Table'];
      else return '';
   }

   async getKeyUsage ({ schema, table }: { schema: string; table: string }) {
      interface KeyResult {
         TABLE_SCHEMA: string;
         TABLE_NAME: string;
         COLUMN_NAME: string;
         ORDINAL_POSITION: number;
         POSITION_IN_UNIQUE_CONSTRAINT: number;
         CONSTRAINT_NAME: string;
         REFERENCED_TABLE_SCHEMA: string;
         REFERENCED_TABLE_NAME: string;
         REFERENCED_COLUMN_NAME: string;
      }

      interface KeyExtraResult {
         CONSTRAINT_NAME: string;
         UPDATE_RULE: string;
         DELETE_RULE: string;
      }

      const { rows } = await this
         .select('*')
         .schema('information_schema')
         .from('KEY_COLUMN_USAGE')
         .where({ TABLE_SCHEMA: `= ${this._str(schema)}`, TABLE_NAME: `= ${this._str(table)}`, REFERENCED_TABLE_NAME: 'IS NOT NULL' })
         .run<KeyResult>();

      const { rows: extras } = await this
         .select('*')
         .schema('information_schema')
         .from('REFERENTIAL_CONSTRAINTS')
         .where({ CONSTRAINT_SCHEMA: `= ${this._str(schema)}`, TABLE_NAME: `= ${this._str(table)}`, REFERENCED_TABLE_NAME: 'IS NOT NULL' })
         .run<KeyExtraResult>();

      return rows.map(field => {
         const extra = extras.find(x => x.CONSTRAINT_NAME === field.CONSTRAINT_NAME);
         return {
            schema: field.TABLE_SCHEMA,
            table: field.TABLE_NAME,
            field: field.COLUMN_NAME,
            position: field.ORDINAL_POSITION,
            constraintPosition: field.POSITION_IN_UNIQUE_CONSTRAINT,
            constraintName: field.CONSTRAINT_NAME,
            refSchema: field.REFERENCED_TABLE_SCHEMA,
            refTable: field.REFERENCED_TABLE_NAME,
            refField: field.REFERENCED_COLUMN_NAME,
            onUpdate: extra.UPDATE_RULE,
            onDelete: extra.DELETE_RULE
         } as antares.QueryForeign;
      });
   }

   async getUsers () {
      const { rows } = await this.raw('SELECT `user` as \'user\', `host` as \'host\', authentication_string AS `password` FROM `mysql`.`user`');

      return rows.map(row => {
         return {
            name: row.user,
            host: row.host,
            password: row.password
         } as {name: string; host: string; password: string};
      });
   }

   /** Connected account, who it can manage and which grant tables it can read */
   private async _usersContext () {
      const { rows: [{ account }] } = await this.raw('SELECT CURRENT_USER() AS account');
      const at = (account as string).lastIndexOf('@');
      const currentUser: antares.UserIdentity = { name: account.slice(0, at), host: account.slice(at + 1) };

      const grantee = `'${currentUser.name}'@'${currentUser.host}'`;
      const { rows: privileges } = await this.raw(`SELECT PRIVILEGE_TYPE FROM information_schema.USER_PRIVILEGES WHERE GRANTEE = ${this._dialect.quoteString(grantee)}`);
      const canManage = privileges.some(row => row.PRIVILEGE_TYPE === 'CREATE USER');

      const canRead = await this.raw('SELECT 1 FROM `mysql`.`user` LIMIT 1').then(() => true, () => false);

      // MariaDB 10.4+: account_locked is in the JSON of mysql.global_priv, not in the mysql.user view
      const hasGlobalPriv = canRead && this._client === 'maria'
         ? await this.raw('SELECT 1 FROM `mysql`.`global_priv` LIMIT 1').then(() => true, () => false)
         : false;

      return { currentUser, canManage, canRead, hasGlobalPriv };
   }

   private async _grantTableColumns (table: 'user' | 'db'): Promise<string[]> {
      const { rows } = await this.raw(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = 'mysql' AND TABLE_NAME = ${this._str(table)} ORDER BY ORDINAL_POSITION`);
      return rows.map(row => row.name);
   }

   private async _lockedAccounts (): Promise<Map<string, boolean>> {
      const { rows } = await this.raw('SELECT `User` AS name, `Host` AS host, JSON_VALUE(`Priv`, \'$.account_locked\') AS locked FROM `mysql`.`global_priv`');
      return new Map(rows.map(row => [`${row.name}@${row.host}`, String(row.locked) === '1' || String(row.locked) === 'true']));
   }

   async getUsersManagementInfo (): Promise<antares.UsersManagementInfo> {
      const { currentUser, canManage, canRead, hasGlobalPriv } = await this._usersContext();
      const attributes: antares.UserAttributeDefinition[] = [];
      let globalPrivileges: string[] = [];
      const scopes: antares.UserPrivilegeScope[] = [];

      if (canRead) {
         const userColumns = await this._grantTableColumns('user');
         const dbColumns = await this._grantTableColumns('db');

         if (userColumns.includes('account_locked') || hasGlobalPriv)
            attributes.push({ name: 'accountLocked', type: 'boolean', group: 'account', default: false });
         if (userColumns.includes('plugin'))
            attributes.push({ name: 'plugin', type: 'text', group: 'account', readonly: true });

         const limits: [string, string][] = [
            ['maxQueriesPerHour', 'max_questions'],
            ['maxUpdatesPerHour', 'max_updates'],
            ['maxConnectionsPerHour', 'max_connections'],
            ['maxUserConnections', 'max_user_connections']
         ];
         for (const [name, column] of limits) {
            if (userColumns.includes(column))
               attributes.push({ name, type: 'number', group: 'limits', default: 0, min: 0 });
         }

         globalPrivileges = this._users.privilegesFromColumns(userColumns);

         const { rows: databases } = await this.raw('SHOW DATABASES');
         scopes.push({
            name: 'database',
            objects: databases.map(row => row.Database),
            privileges: this._users.privilegesFromColumns(dbColumns)
         });
      }

      return {
         currentUser,
         canManage,
         hasHost: true,
         canRename: true,
         passwordRequired: false,
         attributes,
         globalPrivileges,
         scopes,
         roles: null
      };
   }

   async getUsersList (): Promise<antares.UserAccount[]> {
      const { currentUser, canManage, canRead, hasGlobalPriv } = await this._usersContext();

      if (!canRead) // Only the own account is visible
         return [{ ...currentUser, editable: true }];

      const { rows } = await this.raw('SELECT * FROM `mysql`.`user` ORDER BY `User`, `Host`');
      const locked = hasGlobalPriv ? await this._lockedAccounts() : null;

      return rows
         .filter(row => row.is_role !== 'Y') // MariaDB roles
         .map(row => ({
            name: row.User,
            host: row.Host,
            editable: canManage || (row.User === currentUser.name && row.Host === currentUser.host),
            disabled: locked ? !!locked.get(`${row.User}@${row.Host}`) : row.account_locked === 'Y'
         }));
   }

   async getUserDetails (user: antares.UserIdentity): Promise<antares.UserDetails> {
      const { canRead, hasGlobalPriv } = await this._usersContext();
      const details: antares.UserDetails = { name: user.name, host: user.host, attributes: {}, globalPrivileges: [], privileges: {}, roles: [] };

      if (!canRead) return details;

      const where = `WHERE \`User\` = ${this._dialect.quoteString(user.name)} AND \`Host\` = ${this._dialect.quoteString(user.host)}`;
      const { rows: [row] } = await this.raw(`SELECT * FROM \`mysql\`.\`user\` ${where}`);
      if (!row) throw new Error(`User ${user.name}@${user.host} not found`);

      const locked = hasGlobalPriv ? (await this._lockedAccounts()).get(`${user.name}@${user.host}`) ?? false : undefined;
      const { rows: databases } = await this.raw(`SELECT * FROM \`mysql\`.\`db\` ${where}`);

      return {
         ...details,
         attributes: this._users.attributesOfRow(row, locked),
         globalPrivileges: this._users.privilegesOfRow(row),
         privileges: {
            database: databases.reduce((acc, db) => ({ ...acc, [db.Db]: this._users.privilegesOfRow(db) }), {})
         }
      };
   }

   /** Runs users management statements one by one (DDL autocommits), with passwords masked in the logs */
   private async _runUserStatements (statements: string[], password?: string) {
      const secrets = password ? [this._dialect.quoteString(password)] : [];
      for (const sql of statements)
         await this.raw(sql, { split: false, logContent: maskSecrets(sql, secrets) });
   }

   async createUser (params: antares.SaveUserParams) {
      await this._runUserStatements(this._users.createUser(params), params.password);
   }

   async alterUser (params: antares.SaveUserParams) {
      await this._runUserStatements(this._users.alterUser(params), params.password);
   }

   async dropUser (user: antares.UserIdentity) {
      await this._runUserStatements(this._users.dropUser(user));
   }

   async createSchema (params: { name: string; collation: string }) {
      return await this.raw(this._ddl.createSchema(params));
   }

   async alterSchema (params: { name: string; collation: string }) {
      return await this.raw(this._ddl.alterSchema(params));
   }

   async dropSchema (params: { database: string }) {
      return await this.raw(this._ddl.dropSchema(params));
   }

   async getSchemaIdentity ({ schema }: { schema: string }) {
      // MariaDB has no server_uuid before 10.10 (server_uid): host, port and folder together tell a server from another
      const { rows } = await this.raw<antares.QueryResult<Record<string, string>>>(
         'SHOW GLOBAL VARIABLES WHERE Variable_name IN (\'server_uuid\', \'server_uid\', \'hostname\', \'port\', \'datadir\', \'lower_case_table_names\')'
      );
      const variables = rows.map(row => Object.values(row).map(String)).sort(([a], [b]) => a.localeCompare(b));
      const isCaseSensitive = variables.some(([name, value]) => name === 'lower_case_table_names' && value === '0');
      return JSON.stringify([variables, isCaseSensitive ? schema : schema.toLowerCase()]);
   }

   async getDatabaseCollation (params: { database: string }) {
      let collation: string;
      const { rows: collaitons } = await this.raw<antares.QueryResult<{DEFAULT_COLLATION_NAME: string}>>(`SELECT \`DEFAULT_COLLATION_NAME\` FROM \`information_schema\`.\`SCHEMATA\` WHERE \`SCHEMA_NAME\`=${this._str(params.database)}`);

      if (collaitons.length)
         collation = collaitons[0].DEFAULT_COLLATION_NAME;

      return collation;
   }

   async createTable (params: antares.CreateTableParams) {
      return await this.raw(this._ddl.createTable(params));
   }

   async alterTable (params: antares.AlterTableParams) {
      return await this.raw(this._ddl.alterTable(params));
   }

   async duplicateTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.duplicateTable(params));
   }

   async truncateTable (params: { schema: string; table: string; force: boolean }) {
      return await this.raw(this._ddl.truncateTable(params));
   }

   async dropTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.dropTable(params));
   }

   async getViewInformations ({ schema, view }: { schema: string; view: string }) {
      const { rows: algorithm } = await this.raw(`SHOW CREATE VIEW ${this._id(schema)}.${this._id(view)}`);
      const { rows: viewInfo } = await this.raw(`
          SELECT * 
          FROM INFORMATION_SCHEMA.VIEWS
          WHERE TABLE_SCHEMA = ${this._str(schema)} 
          AND TABLE_NAME = ${this._str(view)}
       `);

      return {
         algorithm: parseViewAlgorithm(algorithm[0]['Create View']),
         definer: viewInfo[0].DEFINER.split('@').map((str: string) => `${this._id(str)}`).join('@'),
         security: viewInfo[0].SECURITY_TYPE,
         updateOption: viewInfo[0].CHECK_OPTION === 'NONE' ? '' : viewInfo[0].CHECK_OPTION,
         sql: viewInfo[0].VIEW_DEFINITION,
         name: viewInfo[0].TABLE_NAME
      };
   }

   async dropView (params: { schema: string; view: string }) {
      return await this.raw(this._ddl.dropView(params));
   }

   async alterView (params: { view: antares.AlterViewParams }) {
      return await this.raw(this._ddl.alterView(params));
   }

   async createView (params: antares.CreateViewParams) {
      return await this.raw(this._ddl.createView(params));
   }

   async getTriggerInformations ({ schema, trigger }: { schema: string; trigger: string }) {
      const sql = `SHOW CREATE TRIGGER ${this._id(schema)}.${this._id(trigger)}`;
      const results = await this.raw(sql);

      return results.rows.map(row => parseTrigger(row['SQL Original Statement'], row.Trigger))[0];
   }

   async dropTrigger (params: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.dropTrigger(params));
   }

   async alterTrigger ({ trigger } : {trigger: antares.AlterTriggerParams}) {
      const tempTrigger = Object.assign({}, trigger);
      tempTrigger.name = `Antares_${tempTrigger.name}_tmp`;

      try {
         await this.createTrigger(tempTrigger);
         await this.dropTrigger({ schema: trigger.schema, trigger: tempTrigger.name });
         await this.dropTrigger({ schema: trigger.schema, trigger: trigger.oldName });
         await this.createTrigger(trigger);
      }
      catch (err) {
         return Promise.reject(err);
      }
   }

   async createTrigger (params: antares.CreateTriggerParams) {
      return await this.raw(this._ddl.createTrigger(params), { split: false });
   }

   /** What is known of a routine whose code is given only to who owns it or has the rights on it (`SHOW CREATE` answers null) */
   private async _unreadableRoutine (type: 'PROCEDURE' | 'FUNCTION', schema: string, name: string) {
      interface RoutineRow {
         definer: string;
         note: string;
         security: string;
         isDeterministic: string;
         dataAccess: string;
         returnType: string | null;
      }

      const { rows: [row] } = await this.raw<antares.QueryResult<RoutineRow>>(`SELECT
            DEFINER AS definer,
            ROUTINE_COMMENT AS note,
            SECURITY_TYPE AS security,
            IS_DETERMINISTIC AS isDeterministic,
            SQL_DATA_ACCESS AS dataAccess,
            DTD_IDENTIFIER AS returnType
         FROM information_schema.routines
         WHERE ROUTINE_TYPE = '${type}'
         AND ROUTINE_SCHEMA = ${this._str(schema)}
         AND ROUTINE_NAME = ${this._str(name)}`);
      const at = row?.definer.lastIndexOf('@');

      return {
         definer: row ? `${this._id(row.definer.slice(0, at))}@${this._id(row.definer.slice(at + 1))}` : null,
         sql: '',
         comment: row?.note ?? '',
         security: row?.security ?? 'DEFINER',
         deterministic: row?.isDeterministic === 'YES',
         dataAccess: row?.dataAccess ?? 'CONTAINS SQL',
         returns: row?.returnType ?? 'INT',
         isUnreadable: true
      };
   }

   /** A routine is saved by creating it again: without its code an empty one would take its place */
   private async _checkReadable (type: 'PROCEDURE' | 'FUNCTION', schema: string, name: string) {
      const { rows: [row] } = await this.raw<antares.QueryResult<Record<string, string | null>>>(`SHOW CREATE ${type} ${this._id(schema)}.${this._id(name)}`);
      if (row && !row[type === 'PROCEDURE' ? 'Create Procedure' : 'Create Function'])
         throw new Error(`The code of ${name} can't be read, as this user isn't allowed to: saving would replace it`);
   }

   async getRoutineInformations ({ schema, routine }: { schema: string; routine: string }) {
      interface CreateProcedureResult {
         'Create Procedure'?: string;
         Procedure: string;
      }

      interface ProcedureParamsResult {
         PARAMETER_NAME: string;
         DATA_TYPE: string;
         NUMERIC_PRECISION: string;
         NUMERIC_SCALE: string;
         DATETIME_PRECISION: string;
         CHARACTER_MAXIMUM_LENGTH: string;
         PARAMETER_MODE: string;
      }

      const results = await this.raw<antares.QueryResult<CreateProcedureResult>>(`SHOW CREATE PROCEDURE ${this._id(schema)}.${this._id(routine)}`);

      return results.rows.map(async row => {
         const sql = `SELECT * 
            FROM information_schema.parameters 
            WHERE ROUTINE_TYPE = 'PROCEDURE'
            AND SPECIFIC_NAME = ${this._str(routine)}
            AND SPECIFIC_SCHEMA = ${this._str(schema)}
            ORDER BY ORDINAL_POSITION
         `;

         const results = await this.raw<antares.QueryResult<ProcedureParamsResult>>(sql);

         const parameters = results.rows.map(row => {
            return {
               name: row.PARAMETER_NAME,
               type: row.DATA_TYPE.toUpperCase(),
               length: parameterLength(row),
               context: row.PARAMETER_MODE
            };
         });

         if (!row['Create Procedure']) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { returns, ...infos } = await this._unreadableRoutine('PROCEDURE', schema, routine);
            return { ...infos, parameters, name: row.Procedure };
         }

         const { definer, sql: body, comment, security, deterministic, dataAccess } = parseRoutine(row['Create Procedure']);

         return {
            definer,
            sql: body,
            parameters: parameters || [],
            name: row.Procedure,
            comment,
            security,
            deterministic,
            dataAccess
         };
      })[0];
   }

   async dropRoutine (params: { schema: string; routine: string }) {
      return await this.raw(this._ddl.dropRoutine(params));
   }

   async alterRoutine ({ routine }: {routine: antares.AlterRoutineParams}) {
      const tempProcedure = Object.assign({}, routine);
      tempProcedure.name = `Antares_${tempProcedure.name}_tmp`;

      try {
         await this._checkReadable('PROCEDURE', routine.schema, routine.oldName);
         await this.createRoutine(tempProcedure);
         await this.dropRoutine({ schema: routine.schema, routine: tempProcedure.name });
         await this.dropRoutine({ schema: routine.schema, routine: routine.oldName });
         await this.createRoutine(routine);
      }
      catch (err) {
         return Promise.reject(err);
      }
   }

   async createRoutine (params: antares.CreateRoutineParams) {
      return await this.raw(this._ddl.createRoutine(params), { split: false });
   }

   async getFunctionInformations ({ schema, func }: { schema: string; func: string }) {
      interface CreateFunctionResult {
         'Create Function'?: string;
         Function: string;
      }

      interface FunctionParamsResult {
         PARAMETER_NAME: string;
         DATA_TYPE: string;
         NUMERIC_PRECISION: string;
         NUMERIC_SCALE: string;
         DATETIME_PRECISION: string;
         CHARACTER_MAXIMUM_LENGTH: string;
         PARAMETER_MODE: string;
      }

      const results = await this.raw<antares.QueryResult<CreateFunctionResult>>(`SHOW CREATE FUNCTION ${this._id(schema)}.${this._id(func)}`);

      return results.rows.map(async row => {
         const sql = `SELECT * 
            FROM information_schema.parameters 
            WHERE ROUTINE_TYPE = 'FUNCTION'
            AND SPECIFIC_NAME = ${this._str(func)}
            AND SPECIFIC_SCHEMA = ${this._str(schema)}
            ORDER BY ORDINAL_POSITION
         `;

         const results = await this.raw<antares.QueryResult<FunctionParamsResult>>(sql);

         const parameters = results.rows.filter(row => row.PARAMETER_MODE).map(row => {
            return {
               name: row.PARAMETER_NAME,
               type: row.DATA_TYPE.toUpperCase(),
               length: parameterLength(row),
               context: row.PARAMETER_MODE
            };
         });

         if (!row['Create Function']) {
            const { returns, ...infos } = await this._unreadableRoutine('FUNCTION', schema, func);
            return { ...infos, parameters, name: row.Function, ...parseReturnType(returns) };
         }

         const { definer, sql: body, comment, security, deterministic, dataAccess, returns } = parseRoutine(row['Create Function']);

         return {
            definer,
            sql: body,
            parameters: parameters || [],
            name: row.Function,
            comment,
            security,
            deterministic,
            dataAccess,
            ...parseReturnType(returns)
         };
      })[0];
   }

   async dropFunction (params: { schema: string; func: string }) {
      return await this.raw(this._ddl.dropFunction(params));
   }

   async alterFunction ({ func }: { func: antares.AlterFunctionParams }) {
      const tempProcedure = Object.assign({}, func);
      tempProcedure.name = `Antares_${tempProcedure.name}_tmp`;

      try {
         await this._checkReadable('FUNCTION', func.schema, func.oldName);
         await this.createFunction(tempProcedure);
         await this.dropFunction({ schema: func.schema, func: tempProcedure.name });
         await this.dropFunction({ schema: func.schema, func: func.oldName });
         await this.createFunction(func);
      }
      catch (err) {
         return Promise.reject(err);
      }
   }

   async createFunction (params: antares.CreateFunctionParams) {
      return await this.raw(this._ddl.createFunction(params), { split: false });
   }

   async getEventInformations ({ schema, scheduler }: { schema: string; scheduler: string }) {
      interface CreateFunctionResult {
         'Create Event'?: string;
         Event: string;
      }

      const results = await this.raw<antares.QueryResult<CreateFunctionResult>>(`SHOW CREATE EVENT ${this._id(schema)}.${this._id(scheduler)}`);

      return results.rows.map(row => parseEvent(row['Create Event'], row.Event))[0];
   }

   async dropEvent (params: { schema: string; scheduler: string }) {
      return await this.raw(this._ddl.dropEvent(params));
   }

   async alterEvent (params: { scheduler: antares.AlterEventParams }) {
      return await this.raw(this._ddl.alterEvent(params), { split: false });
   }

   async createEvent (params: antares.CreateEventParams) {
      return await this.raw(this._ddl.createEvent(params), { split: false });
   }

   async enableEvent (params: { schema: string; scheduler: string }) {
      return await this.raw(this._ddl.enableEvent(params), { split: false });
   }

   async disableEvent (params: { schema: string; scheduler: string }) {
      return await this.raw(this._ddl.disableEvent(params), { split: false });
   }

   async getCollations () {
      interface ShowCollationResult {
         // MariaDB 10.10+ lists charset-independent collations (uca1400_*) with NULL Charset, Id and Default
         Charset: string | null;
         Collation: string;
         Compiled: string | null;
         Default: string | null;
         Id: number | null;
         Sortlen: number;
      }

      const { rows } = await this.raw<antares.QueryResult<ShowCollationResult>>('SHOW COLLATION');

      return rows.map(row => {
         return {
            charset: row.Charset,
            collation: row.Collation,
            compiled: !!row.Compiled?.includes('Yes'),
            default: !!row.Default?.includes('Yes'),
            id: row.Id,
            sortLen: row.Sortlen
         };
      });
   }

   /** Global variables, with the session value of a pooled connection where it differs */
   async getVariables () {
      const { rows: global } = await this.raw<antares.QueryResult<ShowVariablesRow>>('SHOW GLOBAL VARIABLES');
      const { rows: session } = await this.raw<antares.QueryResult<ShowVariablesRow>>('SHOW SESSION VARIABLES');

      return mergeMySQLVariables(global, session);
   }

   async getDefaultCollation (): Promise<string | null> {
      const { rows } = await this.raw<antares.QueryResult<{ collation: string }>>('SELECT @@collation_server AS collation');
      return rows[0]?.collation ?? null;
   }

   async getEngines () {
      const sql = 'SHOW ENGINES';
      const { rows } = await this.raw(sql);

      return rows.map(row => {
         return {
            name: row.Engine,
            support: row.Support,
            comment: row.Comment,
            transactions: row.Transactions,
            xa: row.XA,
            savepoints: row.Savepoints,
            isDefault: row.Support.includes('DEFAULT')
         } as {
            name: string;
            support: string;
            comment: string;
            transactions: string;
            xa: string;
            savepoints: string;
            isDefault: boolean;
         };
      });
   }

   /**
    * Plan on the connection of the tab. MySQL: EXPLAIN FORMAT=JSON, and EXPLAIN ANALYZE only in the TREE text (8.0.18+);
    * MariaDB: EXPLAIN and ANALYZE FORMAT=JSON.
    */
   async explainQuery ({ query, schema, tabUid, autocommit, analyze }: ExplainParams): Promise<QueryPlan> {
      const args = { schema, tabUid, autocommit, split: false };
      const statement = query.trim().replace(/;\s*$/, '');
      const plan = async (sql: string) => Object.values((await this.raw(sql, args)).rows[0])[0] as string;

      if (this._client === 'maria')
         return parseMySQLJsonPlan(await plan(`${analyze ? 'ANALYZE' : 'EXPLAIN'} FORMAT=JSON ${statement}`));
      if (analyze)
         return parseMySQLTreePlan(await plan(`EXPLAIN ANALYZE ${statement}`));
      return parseMySQLJsonPlan(await plan(`EXPLAIN FORMAT=JSON ${statement}`));
   }

   async getVersion () {
      const sql = 'SHOW VARIABLES LIKE \'%vers%\'';
      const { rows } = await this.raw(sql);

      return rows.reduce((acc, curr) => {
         switch (curr.Variable_name) {
            case 'version':
               acc.number = curr.Value.split('-')[0];
               // Always "x.y.z-MariaDB..." on MariaDB, while version_comment depends on the distribution
               if (/mariadb/i.test(curr.Value)) acc.flavor = 'maria';
               break;
            case 'version_comment':
               acc.name = curr.Value.replace('(GPL)', '');
               break;
            case 'version_compile_machine':
               acc.arch = curr.Value;
               break;
            case 'version_compile_os':
               acc.os = curr.Value;
               break;
         }
         return acc;
      }, {}) as {
         number: string;
         name: string;
         arch: string;
         os: string;
         /** 'maria' when the server is MariaDB, undefined otherwise (MySQL or a fork) */
         flavor?: 'maria';
      };
   }

   async getProcesses () {
      const sql = 'SELECT `ID`, `USER`, `HOST`, `DB`, `COMMAND`, `TIME`, `STATE`, LEFT(`INFO`, 51200) AS `INFO` FROM `information_schema`.`PROCESSLIST`';

      const { rows } = await this.raw(sql);

      return rows.map(row => {
         return {
            id: row.ID,
            user: row.USER,
            host: row.HOST,
            db: row.DB,
            command: row.COMMAND,
            time: row.TIME,
            state: row.STATE,
            info: row.INFO
         } as {
            id: number;
            user: string;
            host: string;
            db: string;
            command: string;
            time: number;
            state: string;
            info: string;
         };
      });
   }

   async killProcess (id: number) {
      return await this.raw(this._ddl.killProcess(id));
   }

   /** Only the query: a tab with manual commit keeps its open transaction */
   async killTabQuery (tabUid: string) {
      await this._connections.cancelTab(tabUid, id => {
         const sql = this._ddl.killQuery(id);
         this._logger({ cUid: this._cUid, content: sql, level: 'query' });
         return sql;
      });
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

   /**
    * query() of the promise API keeping at most `maxRows` rows of each result set (`truncatedRows` gets the cut ones).
    * The rows beyond are read and discarded: stopping the query would close the connection, and its session
    */
   private _queryLimited (connection: MySQLConnection, options: mysql.QueryOptions, maxRows: number, truncatedRows: WeakSet<unknown[]>) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const core = ('pool' in connection ? connection.pool : (connection as any).connection) as any;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return new Promise<[any, mysql.FieldPacket[]]>((resolve, reject) => {
         // One set per 'fields' event: rows, or the OK packet of a statement without rows (undefined fields)
         const sets: { fields?: mysql.FieldPacket[]; rows: unknown[]; header?: unknown }[] = [];

         core.query(options)
            .on('error', reject)
            .on('fields', (fields?: mysql.FieldPacket[]) => {
               sets.push({ fields, rows: [] });
            })
            .on('result', (row: unknown) => {
               const set = sets[sets.length - 1];
               if (!set.fields)
                  set.header = row;
               else if (set.rows.length < maxRows)
                  set.rows.push(row);
               else
                  truncatedRows.add(set.rows);
            })
            .on('end', () => {
               // The shape of the promise API: a single set, or arrays of sets (procedures)
               const response = sets.map(set => set.fields ? set.rows : set.header);
               const fields = sets.map(set => set.fields);
               resolve(sets.length === 1 ? [response[0], fields[0]] : [response, fields as unknown as mysql.FieldPacket[]]);
            });
      });
   }

   async raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      const { scripts } = this._connections;
      const params = { autocommit: true, ...args };
      const { tabUid } = params;
      const starts = params.autocommit && !!tabUid && startsTransaction(params.split === false ? [sql] : this._querySplitter(sql, 'mysql'), 'mysql');
      return scripts.run(tabUid, starts, () => this._raw<T>(sql, args), {
         isOpen: () => this._connections.isScriptOpen(tabUid),
         close: () => this._connections.closeTab(tabUid)
      });
   }

   hasOpenTransaction (tabUid: string) {
      return this._connections.scripts.has(tabUid);
   }

   private async _raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      this._logger({ cUid: this._cUid, content: args?.logContent ?? sql, level: 'query' });

      args = {
         nest: false,
         details: false,
         split: true,
         comments: true,
         autocommit: true,
         ...args
      };

      if (!args.comments)
         sql = removeOuterComments(sql, 'mysql');

      const resultsArr: antares.QueryResult[] = [];
      let paramsArr = [];
      const queries = args.split
         ? this._querySplitter(sql, 'mysql')
         : [sql];

      const lease = await this._connections.acquire(args);
      const connection = lease.connection;
      // On a shared connection: only the server knows if a procedure left a transaction open
      const canLeaveTransaction = args.autocommit && !!args.tabUid && !this._connections.scripts.has(args.tabUid) && !onlyReads(sql, 'mysql');

      try {
         // Statements of the script, to tell where it stopped if one fails
         const statementCount = queries.filter(statement => statement).length;
         let statementIndex = 0;

         for (const query of queries) {
            if (!query) continue;
            statementIndex++;
            const timeStart = new Date();
            let timeStop: Date;

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const resultSets = await new Promise<any[]>((resolve, reject) => {
               // Nested results are read as arrays: object rows would lose columns with the same name
               const queryOptions = { sql: query, rowsAsArray: args.nest, typeCast: exactValues };
               const truncatedRows = new WeakSet<unknown[]>();
               (args.maxRows
                  ? this._queryLimited(connection, queryOptions, args.maxRows, truncatedRows)
                  : connection.query(queryOptions)
               ).then(async ([response, fields]) => {
                  timeStop = new Date();
                  // Procedures (CALL) return an array of result sets, each with its fields, plus a final OK packet
                  const isMultiResult = Array.isArray(fields?.[0]);
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const sets: [any, mysql.FieldPacket[] | false][] = isMultiResult
                     ? (fields as unknown as mysql.FieldPacket[][])
                        .map((setFields, i): [unknown, mysql.FieldPacket[]] => [(response as unknown[])[i], setFields])
                        .filter(([, setFields]) => Array.isArray(setFields))
                     : [[response, fields || false]];

                  try {
                     const results = [];
                     for (const [setResponse, setFields] of sets) {
                        const result = await toResult(setResponse, setFields);
                        results.push(truncatedRows.has(setResponse) ? { ...result, truncated: true } : result);
                     }
                     resolve(results);
                  }
                  catch (err) {
                     reject(err);
                  }
               }).catch((err) => {
                  reject(err);
               });

               // eslint-disable-next-line @typescript-eslint/no-explicit-any
               const toResult = async (response: any, fieldsArr: mysql.FieldPacket[] | false) => {
                  let queryResult = response;
                  let aliases: string[] = [];
                  let keysArr: antares.QueryForeign[] = [];

                  if (args.nest && Array.isArray(response) && fieldsArr) {
                     const prefixes = fieldsArr.map(field => `${field.table}.`);
                     aliases = uniqueColumnNames(fieldsArr.map(field => field.name), prefixes);
                     queryResult = arrayRowsToObjects(response as unknown[][], aliases.map((alias, i) => `${prefixes[i]}${alias}`));
                  }

                  let remappedFields = fieldsArr
                     ? fieldsArr.map((field, i) => {
                        if (!field || Array.isArray(field))
                           return undefined;

                        const type = this._getType(field as undefined);

                        return {
                           // Computed columns have no original name
                           name: field.orgName || aliases[i] || field.name,
                           alias: aliases[i] ?? field.name,
                           orgName: field.orgName,
                           schema: args.schema || (field as mysql.FieldPacket & {schema: string}).schema,
                           table: field.table,
                           tableAlias: field.table,
                           orgTable: field.orgTable,
                           type: type.name,
                           length: type.length,
                           indexes: undefined as antares.ColumnIndex[],
                           foreigns: undefined as antares.ColumnForeign[]
                        };
                     }).filter(Boolean)
                     : [];

                  if (args.details) {
                     let cachedTable: string;

                     if (remappedFields.length) {
                        paramsArr = remappedFields.map(field => {
                           if (field.orgTable) cachedTable = field.orgTable;// Needed for some queries on information_schema
                           return {
                              table: field.orgTable || cachedTable,
                              schema: field.schema || 'INFORMATION_SCHEMA'
                           };
                        }).filter((val, i, arr) => arr.findIndex(el => el.schema === val.schema && el.table === val.table) === i);

                        for (const paramObj of paramsArr) {
                           if (!paramObj.table || !paramObj.schema) continue;

                           // Column details
                           const columns = await this.getTableColumns(paramObj);
                           const foreigns = await this.getKeyUsage(paramObj);
                           keysArr = keysArr ? [...keysArr, ...foreigns] : foreigns;
                           // It fails where the others find nothing (a temporary table, that only its connection sees)
                           const indexRows = await this.getTableIndexes(paramObj).catch((): TableIndexRow[] => []);
                           remappedFields = remappedFields.map(field => {
                              const detailedField = columns.find(f => f.name === field.name);
                              if (detailedField && field.orgTable === paramObj.table && field.schema === paramObj.schema) {
                                 const { indexes, foreigns: columnForeigns } = columnKeys(field.orgName, indexRows, foreigns);
                                 field = { ...field, ...detailedField, ...(field.type === 'JSON' ? { type: 'JSON' } : {}), indexes, foreigns: columnForeigns }; // A LONGTEXT in MariaDB
                              }
                              return field;
                           });
                        }
                     }
                  }

                  // VECTOR values arrive as float32 bytes: shown and edited as their text
                  const vectorKeys = remappedFields
                     .filter(field => field.type === 'VECTOR')
                     .map(field => args.nest ? `${field.table}.${field.alias}` : field.alias);
                  if (vectorKeys.length && Array.isArray(queryResult)) {
                     for (const row of queryResult) {
                        for (const key of vectorKeys)
                           if (Buffer.isBuffer(row?.[key])) row[key] = vectorToText(row[key]);
                     }
                  }

                  return {
                     duration: timeStop.getTime() - timeStart.getTime(),
                     rows: Array.isArray(queryResult) ? queryResult.some(el => Array.isArray(el)) ? queryResult[0] : queryResult : false,
                     report: !Array.isArray(queryResult) ? queryResult : false,
                     fields: remappedFields,
                     keys: keysArr
                  };
               };
            }).catch(failedStatement(query, statementIndex, statementCount, resultsArr, { client: this._client, hints: mysqlErrorHints }));

            resultsArr.push(...resultSets);
         }
         if (canLeaveTransaction) await this._connections.keepTransaction(args.tabUid, lease);
      }
      catch (err) {
         if (canLeaveTransaction && await this._connections.keepTransaction(args.tabUid, lease)) {
            this._connections.closeTab(args.tabUid);
            throw withRollbackNote(err);
         }
         throw err;
      }
      finally {
         lease.release();
      }

      const result = resultsArr.length === 1 ? resultsArr[0] : resultsArr;

      return result as unknown as T;
   }

   async * streamRows ({ query, ...args }: { query: string } & antares.QueryParams): AsyncGenerator<RowsBatch> {
      this._logger({ cUid: this._cUid, content: query, level: 'query' });
      const lease = await this._connections.acquire({ autocommit: true, ...args });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const connection = lease.connection as any;
      const core = connection.connection;
      const running = core.query({ sql: query, rowsAsArray: true, typeCast: exactValues });
      let packets: mysql.FieldPacket[] = [];
      running.on('fields', (fields: mysql.FieldPacket[]) => {
         packets = fields ?? [];
      });
      const stream = running.stream({ highWaterMark: STREAM_BATCH_SIZE });
      const fields = () => packets.map(field => {
         const type = this._getType(field as undefined);
         return { name: field.name, type: type.name, length: type.length };
      });
      let isRead = false;

      try {
         let hasRows = false;
         // Leaving the loop must not destroy the stream: that would close the connection, and the transaction of a tab
         for await (const rows of batchRows<unknown[]>(whileConnected(core, () => stream.iterator({ destroyOnReturn: false })))) {
            hasRows = true;
            const batchFields = fields();
            // As raw(): VECTOR values arrive as float32 bytes
            const vectors = batchFields.flatMap((field, i) => field.type === 'VECTOR' ? [i] : []);
            for (const row of rows) {
               for (const i of vectors)
                  if (Buffer.isBuffer(row[i])) row[i] = vectorToText(row[i]);
            }
            yield { fields: batchFields, rows };
         }
         isRead = true;
         if (!hasRows) yield { fields: fields(), rows: [] };
      }
      finally {
         if (!isRead) {
            // A pooled connection still receiving rows leaves the pool. The one of a tab keeps its session and transaction:
            // the query is stopped and the rows already on their way are read, unseen
            if (lease.pooled || core._closing || core._fatalError) connection.destroy();
            else {
               const ended = new Promise<void>(resolve => {
                  stream.once('end', resolve);
                  stream.once('error', () => resolve());
                  stream.once('close', resolve);
               });
               stream.on('data', (): void => undefined);
               if (!stream.readableEnded) await this.raw(this._ddl.killQuery(core.connectionId)).catch((): null => null);
               await ended;
            }
         }
         lease.release();
      }
   }
}
