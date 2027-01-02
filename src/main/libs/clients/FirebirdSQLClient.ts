import { FLOAT, NUMBER } from 'common/fieldTypes';
import * as antares from 'common/interfaces/antares';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { parseFirebirdPlan } from 'common/libs/explain/firebird';
import { removeComments, removeOuterComments } from 'common/libs/sqlUtils';
import { columnKeys } from 'common/libs/tableIndexes';
import * as firebird from 'node-firebird';
import * as path from 'path';

import { batchRows, STREAM_BATCH_SIZE } from '../db/core/batchRows';
import { DatabaseClient, DatabasesCapability, DbConfigCapability, ExplainCapability, IdentitySyncCapability, RoutinesCapability, RowsBatch, SchemaIdentityCapability, StreamedField, StreamRowsCapability, UsersCapability } from '../db/core/contracts';
import { arrayRowsToObjects, uniqueColumnNames } from '../db/core/resultRows';
import { failedStatement } from '../db/core/scriptError';
import { maskSecrets, trimmed } from '../db/core/users';
import { defaultExpression, FIELD_TYPE_COLUMNS, ParameterType, parameterTypeSql, sqlSecurity, triggerEvent, typeLength } from '../db/engines/firebird/fieldTypes';
import { FirebirdConnections } from '../db/engines/firebird/FirebirdConnections';
import { FirebirdDdl } from '../db/engines/firebird/FirebirdDdl';
import { FirebirdDialect } from '../db/engines/firebird/FirebirdDialect';
import { ConfigRow, firebirdErrorHints, mapFirebirdConfig, mapFirebirdDatabaseInfo, TriggerGenerator, triggerGenerators } from '../db/engines/firebird/FirebirdParsers';
import { FirebirdUsers } from '../db/engines/firebird/FirebirdUsers';
import { BaseClient } from './BaseClient';

/** Type name of RDB$FIELDS.RDB$FIELD_TYPE (aliased "f"); codes 23-29 exist since Firebird 3 (BOOLEAN) and 4 */
const FIELD_TYPE = `CASE f.RDB$FIELD_TYPE
   WHEN 261 THEN 'BLOB'
   WHEN 14 THEN 'CHAR'
   WHEN 40 THEN 'CSTRING'
   WHEN 11 THEN 'D_FLOAT'
   WHEN 27 THEN 'DOUBLE PRECISION'
   WHEN 10 THEN 'FLOAT'
   WHEN 16 THEN 'BIGINT'
   WHEN 8 THEN 'INTEGER'
   WHEN 9 THEN 'QUAD'
   WHEN 7 THEN 'SMALLINT'
   WHEN 12 THEN 'DATE'
   WHEN 13 THEN 'TIME'
   WHEN 35 THEN 'TIMESTAMP'
   WHEN 37 THEN 'VARCHAR'
   WHEN 23 THEN 'BOOLEAN'
   WHEN 24 THEN 'DECFLOAT(16)'
   WHEN 25 THEN 'DECFLOAT(34)'
   WHEN 26 THEN 'INT128'
   WHEN 28 THEN 'TIME WITH TIME ZONE'
   WHEN 29 THEN 'TIMESTAMP WITH TIME ZONE'
   ELSE 'UNKNOWN'
END`;

/** Integer types stored as NUMERIC/DECIMAL when their sub type is 1/2 (INT128 for precisions over 18, Firebird 4+) */
const SCALED_TYPES = [...NUMBER, ...FLOAT, 'INT128'];

/** COMPUTED BY sources are stored with their parentheses: (A * 2) */
const unwrapParentheses = (source: string) => {
   const trimmed = source.trim();
   return trimmed.startsWith('(') && trimmed.endsWith(')') ? trimmed.slice(1, -1).trim() : trimmed;
};

export class FirebirdSQLClient extends BaseClient implements DatabaseClient, DatabasesCapability, DbConfigCapability, RoutinesCapability, UsersCapability, StreamRowsCapability, IdentitySyncCapability, ExplainCapability, SchemaIdentityCapability {
   protected readonly _ddl = new FirebirdDdl();
   protected readonly _dialect = new FirebirdDialect();
   private readonly _users = new FirebirdUsers();
   private _schema?: string;
   private readonly _connections: FirebirdConnections;
   _params: firebird.Options;

   private _types: Record<number, string> ={
      452: 'CHAR', // Array of char
      448: 'VARCHAR',
      500: 'SMALLINT',
      496: 'INTEGER',
      482: 'FLOAT',
      480: 'DOUBLE',
      530: 'DOUBLE PRECISION',
      510: 'TIMESTAMP',
      520: 'BLOB',
      540: 'VARCHAR', // ARRAY ???
      550: 'QUAD',
      560: 'TIME',
      570: 'DATE',
      580: 'BIGINT',
      32748: 'TIMESTAMP WITH TIME ZONE', // >= 4.0 (extended format)
      32750: 'TIME WITH TIME ZONE', // >= 4.0 (extended format)
      32752: 'INT128', // >= 4.0
      32754: 'TIMESTAMP WITH TIME ZONE', // >= 4.0
      32756: 'TIME WITH TIME ZONE', // >= 4.0
      32760: 'DECFLOAT', // >= 4.0 DECFLOAT(16)
      32762: 'DECFLOAT', // >= 4.0 DECFLOAT(34)
      32764: 'BOOLEAN', // >= 3.0
      32766: 'NULL' // >= 2.5
   }

   constructor (args: antares.ClientParams) {
      super(args);

      this._schema = null;
      this._connections = new FirebirdConnections(this._params, this._poolSize);
   }

   /** `isOctets`: a text column with the character set of the bytes. In the results the sub type of a text is its character set */
   private _getType (type: string, subType?: number, isOctets = subType === 1) {
      let fieldType = type?.trim() ?? 'UNKNOWN';

      if (SCALED_TYPES.includes(fieldType)) {
         if (subType === 1)
            fieldType = 'NUMERIC';
         else if (subType === 2)
            fieldType = 'DECIMAL';
      }

      if (fieldType === 'BLOB') {
         if (subType === 1)
            fieldType = 'BLOB-TEXT';
      }

      if (isOctets) {
         if (fieldType === 'CHAR') fieldType = 'CHAR-BINARY';
         else if (fieldType === 'VARCHAR') fieldType = 'VARBINARY';
      }

      return fieldType;
   }

   /** Quoted identifier (embedded quotes doubled): object names come from the server */
   private _id (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   /** String literal (embedded quotes doubled) */
   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   getTypeInfo (type: string): antares.TypeInformations {
      return this._ddl.getTypeInfo(type);
   }

   connect () {
      return this._connections.connect();
   }

   /** A new attachment (used by the exporter: detach it when done) */
   getConnection () {
      return this._connections.attach();
   }

   async getDbConfig () {
      return { ...this._params };
   }

   getConnectionPool () {
      return this._connections.createPool();
   }

   ping () {
      return this.raw('SELECT rdb$get_context(\'SYSTEM\', \'DB_NAME\') FROM rdb$database');
   }

   destroy () {
      this._connections.destroy();
   }

   use (): void {
      return null;
   }

   /** A database has one schema */
   async getSchemaIdentity () {
      const { rows } = await this.raw<antares.QueryResult<{ NAME: string; CREATED: string }>>(
         'SELECT MON$DATABASE_NAME AS NAME, CAST(MON$CREATION_DATE AS VARCHAR(50)) AS CREATED FROM MON$DATABASE'
      );
      return JSON.stringify([rows[0].NAME.trim(), rows[0].CREATED]);
   }

   getDatabases (): null[] {
      return [];
   }

   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   async getStructure (_schemas: Set<string>) {
      interface TableResult {
         FORMAT: number;
         NAME: string;
         TYPE: string;
         KIND?: number | null;
         FILE?: string | null;
         DESCRIPTION: string | null;
      }

      interface TriggersResult {
         NAME: string;
         RELATION: string;
         SOURCE: string;
      }

      interface ProcedureResult {
         NAME: string;
         COMMENT: string;
         DEFINER: string;
         SOURCE: string;
      }

      const { rows: databases } = await this.raw<antares.QueryResult<{ NAME: string}>>('SELECT rdb$get_context(\'SYSTEM\', \'DB_NAME\') as name FROM rdb$database');

      const filteredDatabases = databases.map(db => {
         return { name: path.basename(db.NAME) };
      });

      const tablesArr: TableResult[] = [];
      const triggersArr: TriggersResult[] = [];
      const proceduresArr: ProcedureResult[] = [];
      let schemaSize = 0;

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      for (const _db of filteredDatabases) {
         // if (!schemas.has(db.name)) continue;

         // 2 are the external ones, 4 and 5 the global temporary ones: only their rows are temporary. RDB$RELATION_TYPE is NULL in databases created before ODS 11.1 (Firebird 2.5 and older)
         const { rows: tables } = await this.raw<antares.QueryResult<TableResult>>(`
            SELECT 
               rdb$relation_name AS NAME,
               rdb$format AS FORMAT,
               rdb$description AS DESCRIPTION,
               RDB$RELATION_TYPE AS KIND,
               RDB$EXTERNAL_FILE AS FILE,
               'table' AS TYPE
            FROM RDB$RELATIONS a
            WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0 
            AND (RDB$RELATION_TYPE IN (0, 2, 4, 5) OR (RDB$RELATION_TYPE IS NULL AND RDB$VIEW_BLR IS NULL))
         `);

         const { rows: views } = await this.raw<antares.QueryResult<TableResult>>(`
            SELECT 
               DISTINCT RDB$VIEW_NAME AS NAME,
               'view' AS TYPE
            FROM RDB$VIEW_RELATIONS    
         `);

         tablesArr.push(...tables, ...views);

         const { rows: triggers } = await this.raw<antares.QueryResult<TriggersResult>>(`
            SELECT
               RDB$TRIGGER_NAME as NAME,
               RDB$RELATION_NAME as RELATION,
               RDB$TRIGGER_SOURCE as SOURCE
            FROM RDB$TRIGGERS
            WHERE RDB$SYSTEM_FLAG=0
            ORDER BY RDB$TRIGGER_NAME;
         `);

         triggersArr.push(...triggers);

         const { rows: procedures } = await this.raw(`
            SELECT 
               RDB$PROCEDURE_NAME AS NAME, 
               RDB$DESCRIPTION AS COMMENT, 
               RDB$PROCEDURE_SOURCE AS SOURCE, 
               RDB$OWNER_NAME AS DEFINER
               FROM RDB$PROCEDURES 
            WHERE RDB$SYSTEM_FLAG=0
            ORDER BY RDB$PROCEDURE_NAME;
         `);

         proceduresArr.push(...procedures);
      }

      return filteredDatabases.map(db => {
         // TABLES
         const remappedTables = tablesArr.map(table => {
            const tableSize = 0;
            schemaSize += tableSize;

            return {
               name: table.NAME?.trim(),
               type: table.TYPE?.trim(),
               rows: false,
               size: false,
               ...(table.KIND === 4 || table.KIND === 5 ? { temporary: table.KIND === 4 ? 'PRESERVE ROWS' : 'DELETE ROWS' } : {}),
               ...(table.FILE ? { externalFile: table.FILE.trim() } : {})
            };
         });

         // TRIGGERS
         const remappedTriggers = triggersArr.map(trigger => {
            return {
               name: trigger.NAME?.trim(),
               table: trigger.RELATION?.trim(),
               statement: trigger.SOURCE
            };
         });

         // PROCEDURES
         const remappedProcedures = proceduresArr.map(procedure => {
            return {
               name: procedure.NAME?.trim(),
               definer: procedure.DEFINER,
               comment: procedure.COMMENT?.trim()
            };
         });

         return {
            name: db.name,
            size: schemaSize,
            tables: remappedTables,
            functions: [] as null[],
            procedures: remappedProcedures,
            triggers: remappedTriggers,
            schedulers: [] as null[]
         };
      });
   }

   async getTableColumns ({ schema, table }: { schema: string; table: string }) {
      interface TableColumnsResult {
         DESCRIPTION?: string;
         FIELD_NAME: string;
         FIELD_TYPE: string;
         FIELD_POSITION: number;
         NOT_NULL: 0 | 1;
         DEFAULT_VALUE: Buffer;
         DEFAULT_SOURCE: string;
         FIELD_LENGTH: number;
         FIELD_PRECISION: number;
         FIELD_SCALE: number;
         EXTERNAL_TYPE: number;
         SUBTYPE: number;
         COLLATION?: string;
         CHARSET: string;
         /** COMPUTED BY (expression) */
         COMPUTED_SOURCE?: string;
         /** 0 GENERATED ALWAYS, 1 GENERATED BY DEFAULT, null when not an identity */
         IDENTITY_TYPE?: number;
      }

      /*
      FIELD_SUB_TYPE

      BLOB
         0 - untyped
         1 - text
         2 - BLR
         3 - access control list
         4 - reserved for future use
         5 - encoded table metadata description
         6 - for storing the details of a cross-database transaction that ends abnormally
      CHAR
         0 - untyped data
         1 - fixed binary data
      NUMERIC FIELD
         0 or NULL - the data type matches the value in the RDB$FIELD_TYPE field
         1 - NUMERIC
         2 - DECIMAL
      */

      const { rows: fields } = await this.raw<antares.QueryResult<TableColumnsResult>>(`
         SELECT 
            r.RDB$FIELD_NAME AS FIELD_NAME,
            r.RDB$DESCRIPTION AS DESCRIPTION,
            r.RDB$DEFAULT_VALUE AS DEFAULT_VALUE,
            r.RDB$NULL_FLAG AS NOT_NULL,
            r.RDB$FIELD_POSITION AS FIELD_POSITION,
            f.RDB$FIELD_LENGTH AS FIELD_LENGTH,
            f.RDB$FIELD_PRECISION AS FIELD_PRECISION,
            f.RDB$FIELD_SCALE AS FIELD_SCALE,
            f.RDB$EXTERNAL_TYPE AS EXTERNAL_TYPE,
            r.RDB$DEFAULT_SOURCE AS DEFAULT_SOURCE,
            r.RDB$IDENTITY_TYPE AS IDENTITY_TYPE,
            ${FIELD_TYPE} AS FIELD_TYPE,
            f.RDB$FIELD_SUB_TYPE AS SUBTYPE,
            f.RDB$COMPUTED_SOURCE AS COMPUTED_SOURCE,
            -- coll.RDB$COLLATION_NAME AS COLLATION,
            cset.RDB$CHARACTER_SET_NAME AS CHARSET
         FROM RDB$RELATION_FIELDS r
         LEFT JOIN RDB$FIELDS f ON r.RDB$FIELD_SOURCE = f.RDB$FIELD_NAME
         -- LEFT JOIN RDB$COLLATIONS coll ON f.RDB$COLLATION_ID = coll.RDB$COLLATION_ID
         LEFT JOIN RDB$CHARACTER_SETS cset ON f.RDB$CHARACTER_SET_ID = cset.RDB$CHARACTER_SET_ID
         WHERE r.RDB$RELATION_NAME=${this._str(table)}
         ORDER BY r.RDB$FIELD_POSITION;
      `);

      return fields.map(field => {
         const defaultValue = field.DEFAULT_SOURCE ? field.DEFAULT_SOURCE.replace('DEFAULT ', '') : null;
         const fieldType = this._getType(field.FIELD_TYPE, field.SUBTYPE, field.CHARSET?.trim() === 'OCTETS');

         return {
            name: field.FIELD_NAME.trim(),
            key: null as null,
            type: fieldType,
            schema: schema,
            table: table,
            numPrecision: field.FIELD_PRECISION ? field.FIELD_PRECISION : null,
            numScale: Math.abs(field.FIELD_SCALE),
            datePrecision: field.FIELD_NAME.trim() === 'TIMESTAMP' ? 4 : null,
            charLength: !SCALED_TYPES.includes(fieldType) ? field.FIELD_LENGTH : null,
            nullable: !field.NOT_NULL,
            unsigned: null as null,
            zerofill: null as null,
            order: field.FIELD_POSITION+1,
            default: defaultValue,
            charset: field.CHARSET,
            collation: null as null,
            autoIncrement: false,
            onUpdate: null as null,
            comment: field.DESCRIPTION?.trim(),
            ...typeof field.IDENTITY_TYPE === 'number' ? { isIdentity: true } : {},
            ...field.COMPUTED_SOURCE
               ? { generated: unwrapParentheses(field.COMPUTED_SOURCE), generatedStorage: 'VIRTUAL' as const }
               : {}
         };
      });
   }

   async getTableApproximateCount ({ table }: { schema: string; table: string }): Promise<number> {
      const { rows } = await this.raw(`SELECT COUNT(*) AS nRows FROM ${this._id(table)}`);

      return rows.length ? rows[0].NROWS : 0;
   }

   async getTableOptions ({ table }: { table: string }) {
      return { name: table };
   }

   /** The plan of Firebird is read when the statement is prepared: nothing runs, and the statement is dropped afterwards */
   async explainQuery ({ query, tabUid, autocommit }: ExplainParams): Promise<QueryPlan> {
      const statement = query.trim().replace(/;\s*$/, '');
      this._logger({ cUid: this._cUid, content: statement, level: 'query' });
      const lease = await this._connections.acquire({ tabUid, autocommit });

      try {
         const target = lease.connection;
         // A tab in manual commit prepares in its own transaction, the others in one rolled back afterwards
         const tabTransaction = !('detach' in target);
         const transaction = tabTransaction
            ? target as firebird.Transaction
            : await new Promise<firebird.Transaction>((resolve, reject) => {
               (target as firebird.Database).transaction(firebird.ISOLATION_READ_COMMITTED_READ_ONLY, (err, tr) => err ? reject(err) : resolve(tr));
            });

         try {
            const plan = await new Promise<string>((resolve, reject) => {
               // eslint-disable-next-line @typescript-eslint/no-explicit-any
               (transaction as any).connection.prepare(transaction, statement, true, (err: Error, prepared: { plan?: string; drop: (cb: () => void) => void }) => {
                  if (err) return reject(err);
                  const text = prepared.plan;
                  prepared.drop(() => resolve(text));
               });
            });
            if (!plan) throw new Error('Firebird gave no plan for this statement');
            return parseFirebirdPlan(plan);
         }
         finally {
            if (!tabTransaction) await new Promise<void>(resolve => transaction.rollback(() => resolve()));
         }
      }
      finally {
         lease.release();
      }
   }

   async syncIdentities ({ table, columns }: { schema: string; table: string; columns: string[] }) {
      let byTriggers: Map<string, TriggerGenerator>;
      for (const column of columns) {
         const { rows: [identity] } = await this.raw<antares.QueryResult<{ GEN: string; INCREMENT: number }>>(`
            SELECT TRIM(f.RDB$GENERATOR_NAME) AS GEN, g.RDB$GENERATOR_INCREMENT AS INCREMENT
            FROM RDB$RELATION_FIELDS f
            JOIN RDB$GENERATORS g ON g.RDB$GENERATOR_NAME = f.RDB$GENERATOR_NAME
            WHERE f.RDB$RELATION_NAME = ${this._str(table)} AND f.RDB$FIELD_NAME = ${this._str(column)} AND f.RDB$IDENTITY_TYPE IS NOT NULL
         `);
         if (!identity) {
            byTriggers ??= await this._triggerGenerators(table);
            if (byTriggers.has(column)) await this._syncTriggerGenerator(table, column, byTriggers.get(column));
            continue;
         }
         if (Number(identity.INCREMENT) <= 0) continue;

         const read = async () => {
            const { rows: [row] } = await this.raw<antares.QueryResult<{ TOP: string | null; CURRENT_ID: string }>>(`
               SELECT CAST(MAX(${this._id(column)}) AS VARCHAR(40)) AS TOP, CAST(GEN_ID(${this._id(identity.GEN)}, 0) AS VARCHAR(40)) AS CURRENT_ID
               FROM ${this._id(table)}
            `);
            return { top: row.TOP === null ? null : BigInt(row.TOP), current: BigInt(row.CURRENT_ID) };
         };
         const increment = BigInt(identity.INCREMENT);
         const { top, current } = await read();
         if (top === null || current + increment > top) continue; // The next value already comes after

         const restart = (value: bigint) => this.raw(`ALTER TABLE ${this._id(table)} ALTER COLUMN ${this._id(column)} RESTART WITH ${value}`);
         await restart(top);
         // Firebird 3 gives the value after the one of RESTART WITH, Firebird 4+ that one itself
         if ((await read()).current < top) await restart(top + increment);
      }
   }

   /** Generators that the active BEFORE INSERT triggers of a table give to its columns */
   private async _triggerGenerators (table: string) {
      const { rows } = await this.raw<antares.QueryResult<{ SOURCE: string | null }>>(`
         SELECT RDB$TRIGGER_SOURCE AS SOURCE FROM RDB$TRIGGERS
         WHERE RDB$RELATION_NAME = ${this._str(table)} AND RDB$TRIGGER_TYPE IN (1, 17, 25, 113)
         AND COALESCE(RDB$TRIGGER_INACTIVE, 0) = 0 AND COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         ORDER BY RDB$TRIGGER_SEQUENCE
      `);
      const generators = new Map<string, TriggerGenerator>();
      for (const { SOURCE } of rows) {
         for (const [column, generator] of triggerGenerators(SOURCE || ''))
            if (!generators.has(column)) generators.set(column, generator);
      }
      return generators;
   }

   /** Moves a generator up to the highest value of the column: the next row takes the one after */
   private async _syncTriggerGenerator (table: string, column: string, { generator, step }: TriggerGenerator) {
      const { rows: [row] } = await this.raw<antares.QueryResult<{ TOP: string | null; CURRENT_ID: string; INCREMENT: number | null }>>(`
         SELECT CAST(MAX(t.${this._id(column)}) AS VARCHAR(40)) AS TOP, CAST(GEN_ID(${this._id(generator)}, 0) AS VARCHAR(40)) AS CURRENT_ID,
            (SELECT RDB$GENERATOR_INCREMENT FROM RDB$GENERATORS WHERE RDB$GENERATOR_NAME = ${this._str(generator)}) AS INCREMENT
         FROM ${this._id(table)} t
      `);
      const increment = BigInt(step ?? row.INCREMENT ?? 1);
      if (row.TOP === null || increment <= 0n) return;
      const top = BigInt(row.TOP);
      const current = BigInt(row.CURRENT_ID);
      if (current + increment > top) return; // The next value already comes after
      await this.raw(`SELECT GEN_ID(${this._id(generator)}, ${top - current}) FROM RDB$DATABASE`);
   }

   async getTableIndexes ({ table }: { schema: string; table: string }) {
      interface ShowIndexesResult {
         INDEX_NAME: string;
         FIELD_NAME: string;
         TABLE_NAME: string;
         INDEX_TYPE: string;
         INDEX_UNIQUE: number;
         CONDITION: string | null;
      }

      const remappedIndexes = [];
      // Partial indexes (WHERE condition): Firebird 5+
      const condition = await this._hasSystemColumn('RDB$INDICES', 'RDB$CONDITION_SOURCE') ? 'ix.RDB$CONDITION_SOURCE' : 'NULL';

      // Every index of the table: constraint ones (PRIMARY KEY, UNIQUE, FOREIGN KEY) and the ones created with
      // CREATE [UNIQUE] INDEX, which have no constraint. Expression indexes have no segments and are left out.
      const { rows: indexes } = await this.raw<antares.QueryResult<ShowIndexesResult>>(`
         SELECT
            ix.rdb$index_name AS INDEX_NAME,
            sg.rdb$field_name AS FIELD_NAME,
            ix.rdb$relation_name AS TABLE_NAME,
            rc.rdb$constraint_type AS INDEX_TYPE,
            ix.RDB$UNIQUE_FLAG AS INDEX_UNIQUE,
            ${condition} AS CONDITION
         FROM
            rdb$indices ix
            JOIN rdb$index_segments sg ON ix.rdb$index_name = sg.rdb$index_name
            LEFT JOIN rdb$relation_constraints rc ON rc.rdb$index_name = ix.rdb$index_name
         WHERE
            ix.rdb$relation_name = ${this._str(table)}
         ORDER BY
            ix.rdb$index_name, sg.rdb$field_position
      `);

      for (const index of indexes) {
         const constraintType = index.INDEX_TYPE?.trim();
         // Stored with its keyword: "WHERE deleted = 0"
         const where = index.CONDITION ? String(index.CONDITION).trim().replace(/^WHERE\s+/i, '') : '';

         remappedIndexes.push({
            name: index.INDEX_NAME.trim(),
            column: index.FIELD_NAME.trim(),
            indexType: null as never,
            type: constraintType === 'PRIMARY KEY'
               ? 'PRIMARY'
               : constraintType || (index.INDEX_UNIQUE === 1 ? 'UNIQUE' : 'INDEX'),
            cardinality: null as never,
            comment: '',
            indexComment: '',
            ...(where ? { where } : {})
         });
      }

      return remappedIndexes;
   }

   async getKeyUsage ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface KeyResult {
         PKTABLE_NAME: string;
         PKCOLUMN_NAME: string;
         FKTABLE_NAME: string;
         FKCOLUMN_NAME: string;
         KEY_SEQ: number;
         UPDATE_RULE: string;
         DELETE_RULE: string;
         PK_NAME: string;
         FK_NAME: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<KeyResult>>(`
         SELECT 
            PK.RDB$RELATION_NAME as PKTABLE_NAME,
            ISP.RDB$FIELD_NAME as PKCOLUMN_NAME,
            FK.RDB$RELATION_NAME as FKTABLE_NAME,
            ISF.RDB$FIELD_NAME as FKCOLUMN_NAME,
            (ISP.RDB$FIELD_POSITION + 1) as KEY_SEQ,
            RC.RDB$UPDATE_RULE as UPDATE_RULE,
            RC.RDB$DELETE_RULE as DELETE_RULE,
            PK.RDB$CONSTRAINT_NAME as PK_NAME,
            FK.RDB$CONSTRAINT_NAME as FK_NAME
         FROM
            RDB$RELATION_CONSTRAINTS PK,
            RDB$RELATION_CONSTRAINTS FK,
            RDB$REF_CONSTRAINTS RC,
            RDB$INDEX_SEGMENTS ISP,
            RDB$INDEX_SEGMENTS ISF
         WHERE FK.RDB$RELATION_NAME = ${this._str(table)} 
            and FK.RDB$CONSTRAINT_NAME = RC.RDB$CONSTRAINT_NAME 
            and PK.RDB$CONSTRAINT_NAME = RC.RDB$CONST_NAME_UQ 
            and ISP.RDB$INDEX_NAME = PK.RDB$INDEX_NAME 
            and ISF.RDB$INDEX_NAME = FK.RDB$INDEX_NAME 
            and ISP.RDB$FIELD_POSITION = ISF.RDB$FIELD_POSITION 
         ORDER BY 1, 5 
      `);

      return rows.map(field => {
         return {
            schema: schema,
            table: table,
            field: field.FKCOLUMN_NAME.trim(),
            position: field.KEY_SEQ,
            constraintPosition: null as null,
            constraintName: field.FK_NAME.trim(),
            refSchema: schema,
            refTable: field.PKTABLE_NAME.trim(),
            refField: field.PKCOLUMN_NAME.trim(),
            onUpdate: field.UPDATE_RULE.trim(),
            onDelete: field.DELETE_RULE.trim()
         };
      });
   }

   async getUsers (): Promise<void> {
      return null;
   }

   /** Connected user and whether it administers the security database (SYSDBA, RDB$ADMIN role or admin user) */
   private async _usersContext () {
      const { rows: [current] } = await this.raw('SELECT CURRENT_USER AS NAME, CURRENT_ROLE AS ROLE_NAME FROM RDB$DATABASE');
      const name = trimmed(current.NAME) as string;
      const role = trimmed(current.ROLE_NAME) as string;

      // SEC$USERS exists since Firebird 3
      const { rows: [own] } = await this.raw('SELECT SEC$ADMIN AS IS_ADMIN FROM SEC$USERS WHERE SEC$USER_NAME = CURRENT_USER')
         .catch(() => {
            throw new Error('Users management requires Firebird 3.0 or later');
         });

      return {
         currentUser: { name },
         canManage: name === 'SYSDBA' || role === 'RDB$ADMIN' || !!own?.IS_ADMIN
      };
   }

   async getUsersManagementInfo (): Promise<antares.UsersManagementInfo> {
      const { currentUser, canManage } = await this._usersContext();
      const { rows: roles } = await this.raw('SELECT RDB$ROLE_NAME AS NAME FROM RDB$ROLES ORDER BY RDB$ROLE_NAME');

      return {
         currentUser,
         canManage,
         hasHost: false,
         canRename: false,
         passwordRequired: true,
         attributes: [
            { name: 'firstName', type: 'text', group: 'account', default: null },
            { name: 'middleName', type: 'text', group: 'account', default: null },
            { name: 'lastName', type: 'text', group: 'account', default: null },
            { name: 'active', type: 'boolean', group: 'account', default: true },
            { name: 'admin', type: 'boolean', group: 'account', default: false, disabled: !canManage }
         ],
         globalPrivileges: [],
         scopes: [],
         roles: roles.map(row => trimmed(row.NAME) as string)
      };
   }

   async getUsersList (): Promise<antares.UserAccount[]> {
      const { currentUser, canManage } = await this._usersContext();
      // Users without admin rights see only their own account
      const { rows } = await this.raw('SELECT SEC$USER_NAME AS NAME, SEC$PLUGIN AS PLUGIN, SEC$ACTIVE AS ACTIVE FROM SEC$USERS ORDER BY SEC$USER_NAME');

      return rows.map(row => {
         const name = trimmed(row.NAME) as string;
         return {
            name,
            plugin: trimmed(row.PLUGIN) as string,
            editable: canManage || name === currentUser.name,
            disabled: !row.ACTIVE
         };
      });
   }

   async getUserDetails (user: antares.UserIdentity): Promise<antares.UserDetails> {
      const name = this._dialect.quoteString(user.name);
      const plugin = user.plugin ? ` AND SEC$PLUGIN = ${this._dialect.quoteString(user.plugin)}` : '';

      const { rows: [row] } = await this.raw(`SELECT * FROM SEC$USERS WHERE SEC$USER_NAME = ${name}${plugin}`);
      if (!row) throw new Error(`User ${user.name} not found`);

      const { rows: roles } = await this.raw(`SELECT RDB$RELATION_NAME AS NAME FROM RDB$USER_PRIVILEGES WHERE RDB$PRIVILEGE = 'M' AND RDB$USER_TYPE = 8 AND RDB$USER = ${name} ORDER BY 1`);

      return {
         name: trimmed(row.SEC$USER_NAME) as string,
         plugin: trimmed(row.SEC$PLUGIN) as string,
         attributes: this._users.attributesOfRow(row),
         globalPrivileges: [],
         privileges: {},
         roles: roles.map(r => trimmed(r.NAME) as string)
      };
   }

   /** Runs users management statements one by one, with passwords masked in the logs */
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
      await this._runUserStatements(this._users.dropUser(await this.getUserDetails(user)));
   }

   async createTable (params: antares.CreateTableParams) {
      return await this.raw(this._ddl.createTable(params));
   }

   async alterTable (params: antares.AlterTableParams) {
      const { indexChanges } = params;
      let constraintIndexes: Set<string> | undefined;

      // A UNIQUE index can be a constraint or a CREATE UNIQUE INDEX: the catalog tells how to drop it
      if (indexChanges.changes.length || indexChanges.deletions.length) {
         const { rows } = await this.raw<antares.QueryResult<{ INDEX_NAME: string }>>(`
            SELECT rdb$index_name AS INDEX_NAME
            FROM rdb$relation_constraints
            WHERE rdb$relation_name = ${this._str(params.table)} AND rdb$index_name IS NOT NULL
         `);
         constraintIndexes = new Set(rows.map(row => row.INDEX_NAME.trim()));
      }

      return await this.raw(this._ddl.alterTable(params, constraintIndexes));
   }

   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   async duplicateTable (params: { schema: string; table: string }) { // TODO: retrive table informations and create a copy
      // const sql = `CREATE TABLE "${params.table}_copy" AS SELECT * FROM "${params.table}"`;
      // return await this.raw(sql);
   }

   async truncateTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.truncateTable(params));
   }

   async dropTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.dropTable(params));
   }

   async getViewInformations ({ view }: { schema: string; view: string }) {
      const sql = `
         SELECT rdb$view_source as sql
         FROM rdb$relations
         WHERE rdb$relation_name = ${this._str(view)}
      `;
      const results = await this.raw(sql);

      return results.rows.map(row => {
         return {
            sql: row.SQL,
            name: view
         };
      })[0];
   }

   async dropView (params: { schema: string; view: string }) {
      return await this.raw(this._ddl.dropView(params));
   }

   async alterView ({ view }: { view: antares.AlterViewParams }) {
      try {
         await this.dropView({ schema: view.schema, view: view.oldName });
         await this.createView(view);
      }
      catch (err) {
         return Promise.reject(err);
      }
   }

   async createView (params: antares.CreateViewParams) {
      return await this.raw(this._ddl.createView(params));
   }

   async getTriggerInformations ({ trigger }: { schema: string; trigger: string }) {
      const sql = `
         SELECT
            RDB$TRIGGER_NAME as name,
            RDB$RELATION_NAME as relation,
            RDB$TRIGGER_SOURCE as sql,
            RDB$TRIGGER_TYPE as type
         FROM RDB$TRIGGERS
         WHERE RDB$SYSTEM_FLAG=0
         AND RDB$TRIGGER_NAME = ${this._str(trigger)};
      `;
      const results = await this.raw(sql);

      return results.rows.map(row => {
         // The text of the server starts with AS: what is before BEGIN (variables, comments) is part of the code
         const sql = (row.SQL ?? '').trim().replace(/^AS\b/i, '').trim();
         // Of the database: it has no table
         if (!row.RELATION) return { sql, name: trigger, databaseEvent: triggerEvent(Number(row.TYPE)) ?? 'DDL' };
         const [activation, ...events] = triggerEvent(Number(row.TYPE)).split(/ OR | /);
         return {
            sql,
            name: trigger,
            table: row.RELATION.trim(),
            activation,
            event: events
         };
      })[0];
   }

   async dropTrigger (params: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.dropTrigger(params));
   }

   /** What the editor doesn't show */
   private async _triggerSettings (trigger: string) {
      const hasSecurity = await this._hasSystemColumn('RDB$TRIGGERS', 'RDB$SQL_SECURITY');
      const { rows } = await this.raw<antares.QueryResult<{ RELATION: string | null; KIND: number; POS: number | null; INACTIVE: number | null; SECURITY: boolean | null; COMMENT: string | null }>>(`
         SELECT
            TRIM(RDB$RELATION_NAME) AS RELATION,
            RDB$TRIGGER_TYPE AS KIND,
            RDB$TRIGGER_SEQUENCE AS POS,
            RDB$TRIGGER_INACTIVE AS INACTIVE,
            ${hasSecurity ? 'RDB$SQL_SECURITY' : 'NULL'} AS SECURITY,
            RDB$DESCRIPTION AS COMMENT
         FROM RDB$TRIGGERS
         WHERE RDB$TRIGGER_NAME = ${this._str(trigger)}
      `);
      if (!rows.length) return undefined;
      const [{ RELATION, KIND, POS, INACTIVE, SECURITY, COMMENT }] = rows;
      return { table: RELATION, databaseEvent: RELATION ? undefined : triggerEvent(Number(KIND)) ?? 'DDL', position: POS ?? 0, isInactive: !!INACTIVE, security: sqlSecurity(SECURITY), comment: COMMENT };
   }

   async alterTrigger ({ trigger } : {trigger: antares.AlterTriggerParams}) {
      const { schema, name, oldName = name } = trigger;
      const settings = await this._triggerSettings(oldName);
      // One statement, that leaves the rest as it is. One that isn't there anymore is an error of the server
      if (!settings || (name === oldName && (settings.databaseEvent || trigger.table === settings.table)))
         return await this.raw(this._ddl.alterTrigger({ ...trigger, name: oldName }, settings), { split: false });
      // The catalog has its statements as the bits of a number
      if (settings.databaseEvent === 'DDL') throw new Error('The name of a DDL trigger can\'t be changed here');

      // A trigger can't change its name or its table. The code is tried first, without running it twice
      const tempName = 'Antares_trigger_tmp';
      await this.raw(this._ddl.createTrigger({ ...trigger, name: tempName }, { ...settings, isInactive: true }), { split: false });
      await this.dropTrigger({ schema, trigger: tempName });
      await this.dropTrigger({ schema, trigger: oldName });
      await this.raw(this._ddl.createTrigger(trigger, settings), { split: false });
      if (settings.comment) await this.raw(this._ddl.commentTrigger(name, settings.comment), { split: false });
   }

   async createTrigger (params: antares.CreateTriggerParams) {
      return await this.raw(this._ddl.createTrigger(params), { split: false });
   }

   /** System table columns added by newer Firebird versions, checked once per client */
   private readonly _systemColumns = new Map<string, Promise<boolean>>();

   /** Whether a system table has a column, e.g. RDB$PROCEDURES.RDB$SQL_SECURITY (Firebird 4+) */
   private _hasSystemColumn (relation: string, field: string) {
      const key = `${relation}.${field}`;
      if (!this._systemColumns.has(key)) {
         this._systemColumns.set(key, this.raw<antares.QueryResult<{ FOUND: number }>>(`
            SELECT COUNT(*) AS FOUND FROM RDB$RELATION_FIELDS
            WHERE RDB$RELATION_NAME = ${this._str(relation)} AND RDB$FIELD_NAME = ${this._str(field)}
         `).then(({ rows }) => Number(rows[0]?.FOUND) > 0).catch(() => false));
      }
      return this._systemColumns.get(key);
   }

   async getRoutineInformations ({ routine }: { schema: string; routine: string }) {
      interface ProcedureResult {
         NAME: string;
         COMMENT: string;
         DEFINER: string;
         SOURCE: string;
         /** null when it isn't declared: the default of the database is used */
         SECURITY: boolean | null;
      }

      interface ProcedureParamsResult extends ParameterType {
         PARAMETER_NAME: string;
         FIELD_TYPE: string;
         CONTEXT: string;
         DEFAULT_SOURCE: string | null;
      }

      const { rows: [procedure] } = await this.raw<antares.QueryResult<ProcedureResult>>(`
         SELECT 
            RDB$PROCEDURE_NAME AS NAME, 
            RDB$DESCRIPTION AS COMMENT, 
            RDB$PROCEDURE_SOURCE AS SOURCE, 
            RDB$OWNER_NAME AS DEFINER,
            ${await this._hasSystemColumn('RDB$PROCEDURES', 'RDB$SQL_SECURITY') ? 'RDB$SQL_SECURITY' : 'NULL'} AS SECURITY
         FROM RDB$PROCEDURES 
         WHERE RDB$SYSTEM_FLAG = 0
         AND RDB$PROCEDURE_NAME = ${this._str(routine)};
      `);

      if (procedure) {
         const { rows: parameters } = await this.raw<antares.QueryResult<ProcedureParamsResult>>(`
            SELECT 
               p.RDB$PARAMETER_NAME AS PARAMETER_NAME,
               p.RDB$PARAMETER_TYPE AS CONTEXT,
               p.RDB$DEFAULT_SOURCE AS DEFAULT_SOURCE,
               p.RDB$NULL_FLAG AS "notnull",
               TRIM(p.RDB$FIELD_SOURCE) AS "source",
               p.RDB$PARAMETER_MECHANISM AS "mechanism",
               TRIM(p.RDB$RELATION_NAME) AS "relation",
               TRIM(p.RDB$FIELD_NAME) AS "field",
               TRIM(co.RDB$COLLATION_NAME) AS "collation",
               ${FIELD_TYPE} AS FIELD_TYPE,
               ${FIELD_TYPE_COLUMNS}
            FROM RDB$PROCEDURE_PARAMETERS p
            JOIN RDB$FIELDS f ON f.RDB$FIELD_NAME = p.RDB$FIELD_SOURCE
            LEFT JOIN RDB$CHARACTER_SETS cs ON cs.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
            LEFT JOIN RDB$COLLATIONS co ON co.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
               AND co.RDB$COLLATION_ID = COALESCE(p.RDB$COLLATION_ID, f.RDB$COLLATION_ID)
            WHERE p.RDB$SYSTEM_FLAG = 0
            AND RDB$PROCEDURE_NAME = ${this._str(routine)}
            ORDER BY p.RDB$PARAMETER_TYPE, p.RDB$PARAMETER_NUMBER
         `);

         const remappedParams = parameters.map(param => {
            const type = this._getType(param.FIELD_TYPE, param.subType, param.charset === 'OCTETS');
            const length = typeLength(param);
            return {
               name: param.PARAMETER_NAME.trim(),
               type,
               length,
               context: param.CONTEXT ? 'OUT' : 'IN',
               default: param.DEFAULT_SOURCE ? defaultExpression(param.DEFAULT_SOURCE) : undefined,
               notNull: !!param.notnull,
               declared: { type, length, sql: parameterTypeSql(param, name => this._id(name)) }
            };
         });

         return {
            definer: procedure.DEFINER,
            sql: procedure.SOURCE,
            parameters: remappedParams || [],
            name: procedure.NAME.trim(),
            comment: '',
            security: procedure.SECURITY === null ? '' : procedure.SECURITY ? 'DEFINER' : 'INVOKER',
            deterministic: false,
            dataAccess: 'CONTAINS SQL'
         };
      }
      else {
         return {
            definer: null,
            sql: '',
            parameters: [],
            name: routine,
            comment: '',
            security: '',
            deterministic: false,
            dataAccess: 'CONTAINS SQL'
         };
      }
   }

   async dropRoutine (params: { routine: string }) {
      return await this.raw(this._ddl.dropRoutine(params));
   }

   async alterRoutine ({ routine }: {routine: antares.AlterRoutineParams}) {
      const tempProcedure = Object.assign({}, routine);
      tempProcedure.name = `Antares_${tempProcedure.name}_tmp`;

      try {
         await this.createRoutine(tempProcedure);
         await this.dropRoutine({ routine: tempProcedure.name });
         await this.dropRoutine({ routine: routine.oldName });
         await this.createRoutine(routine);
      }
      catch (err) {
         return Promise.reject(err);
      }
   }

   async createRoutine (params: antares.CreateRoutineParams) {
      return await this.raw(this._ddl.createRoutine(params), { split: false });
   }

   async getEngines () {
      return {
         name: 'Firebird',
         support: 'YES',
         comment: '',
         isDefault: true
      };
   }

   async getVersion () {
      const sql = `
         SELECT 
            rdb$get_context('SYSTEM', 'ENGINE_VERSION') as version,
            rdb$get_context('SYSTEM', 'NETWORK_PROTOCOL') as protocol,
            RDB$GET_CONTEXT('SYSTEM', 'CLIENT_ADDRESS') AS address
         FROM rdb$database`;
      const { rows } = await this.raw(sql);

      return {
         number: rows[0].VERSION,
         name: 'Firebird SQL',
         arch: rows[0].PROTOCOL,
         os: rows[0].ADDRESS
      };
   }

   async getProcesses (): Promise<void> {
      return null;
   }

   async killProcess (): Promise<void> {
      return null;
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

   async raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      interface FieldData {
         type: number;
         nullable: boolean;
         subType: number;
         scale: number;
         length: number;
         field: string;
         relation: string;
         alias: string;
       }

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
         sql = removeOuterComments(sql, 'firebird');

      const resultsArr = [];
      let paramsArr = [];
      const queries = args.split
         ? this._querySplitter(sql, 'firebird')
         : [sql];

      let lease = await this._connections.acquire(args);
      let connection = lease.connection;

      try {
         // Statements of the script, to tell where it stopped if one fails
         const statementCount = queries.filter(statement => statement).length;
         let statementIndex = 0;
         let isEnded = false;

         for (const query of queries) {
            if (!query) continue;
            statementIndex++;

            // Every statement is already committed: the COMMIT of scripts (e.g. dumps for isql) would fail on the driver transaction
            if (args.autocommit && /^\s*COMMIT(\s+WORK)?\s*;?\s*$/i.test(query)) {
               resultsArr.push({ rows: false, report: null, fields: [], keys: [], duration: 0 });
               continue;
            }

            // The driver has its own way to end the transaction of a tab: the next statement gets another
            const end = !args.autocommit && args.tabUid && /^\s*(COMMIT|ROLLBACK)(?:\s+WORK)?\s*;?\s*$/i.exec(removeComments(query, 'firebird'))?.[1];
            if (end) {
               lease.release();
               await (end.toUpperCase() === 'COMMIT' ? this._connections.commitTab(args.tabUid) : this._connections.rollbackTab(args.tabUid));
               resultsArr.push({ rows: false, report: null, fields: [], keys: [], duration: 0 });
               isEnded = true;
               continue;
            }
            if (isEnded) {
               lease = await this._connections.acquire(args);
               connection = lease.connection;
               isEnded = false;
            }

            const timeStart = new Date();
            let timeStop;
            let keysArr: antares.QueryForeign[] = [];
            let truncated = false;

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { rows, report, fields, keys, duration }: any = await new Promise((resolve, reject) => {
               (async () => {
                  let queryResult;
                  let remappedFields: {
                     name: string;
                     alias: string;
                     orgName: string;
                     schema: string;
                     table: string;
                     tableAlias: string;
                     orgTable: string;
                     type: string;
                     length: number;
                     key?: string;
                     generated?: string;
                     generatedStorage?: 'VIRTUAL' | 'STORED';
                 }[];

                  try {
                     // With maxRows the rows are streamed: the ones beyond the limit are read and discarded
                     const keptRows: unknown[] = [];
                     const queryOptions = args.maxRows
                        ? {
                           asObject: false,
                           asStream: true,
                           on: (row: unknown) => {
                              if (keptRows.length < args.maxRows) keptRows.push(row);
                              else truncated = true;
                           }
                        }
                        : { asObject: false };

                     queryResult = await new Promise<unknown[]>((resolve, reject) => {
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        (connection as any).query(query, [], async (err: any, res: any, fields: FieldData[]) => { // <- fields is not natively typed or documented
                           if (err) {
                              reject(err);
                              return;
                           }
                           // EXECUTE PROCEDURE and INSERT ... RETURNING: the driver returns their only row, not a list of rows
                           if (Array.isArray(res) && res.length && !Array.isArray(res[0])) res = [res];
                           // Streamed rows: the driver returns an empty array
                           else if (args.maxRows && (Array.isArray(res) || keptRows.length)) res = keptRows;

                           try { // An error here would leave the query pending forever
                              const remappedResponse = [];
                              // Array rows: object rows would lose columns with the same name
                              const aliases = fields ? uniqueColumnNames(fields.map(field => field.alias)) : [];

                              if (res) {
                                 for (const row of res) {
                                    for (const key in row) {
                                       if (typeof row[key] === 'function') { // A BLOB, read on demand
                                          const result = await new Promise((resolve, reject) => {
                                             // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                             row[key]((err: any, _name: string, event: any) => {
                                                if (err)
                                                   return reject(err);

                                                const buffArr: Buffer[] = [];
                                                event.on('data', (chunk: Buffer) => {
                                                   buffArr.push(chunk);
                                                });

                                                event.on('end', () => {
                                                   resolve(Buffer.concat(buffArr));
                                                });
                                             });
                                          });

                                          row[key] = result;
                                       }
                                    }

                                    remappedResponse.push(row);
                                 }
                              }

                              if (fields) {
                                 remappedFields = fields.map((field, i) => {
                                    const fieldType = this._getType(this._types[field.type], field.subType);

                                    return {
                                       name: field.alias,
                                       alias: aliases[i],
                                       orgName: field.field,
                                       schema: args.schema,
                                       table: field.relation,
                                       tableAlias: field.relation,
                                       orgTable: field.relation,
                                       type: fieldType,
                                       length: fieldType === 'TIMESTAMP' ? 4 : field.length,
                                       key: undefined as string
                                    };
                                 });
                              }

                              resolve(fields ? arrayRowsToObjects(remappedResponse, aliases) : remappedResponse);
                           }
                           catch (error) {
                              reject(error);
                           }
                        }, queryOptions);
                     });

                     if (args.details) {
                        if (remappedFields?.length) {
                           paramsArr = remappedFields.map(field => {
                              return {
                                 table: field.orgTable,
                                 schema: field.schema
                              };
                           }).filter((val, i, arr) => arr.findIndex(el => el.table === val.table) === i);

                           for (const paramObj of paramsArr) {
                              if (!paramObj.table || !paramObj.schema) continue;

                              try { // Column details
                                 const indexes = await this.getTableIndexes(paramObj);
                                 const foreigns = await this.getKeyUsage(paramObj);
                                 keysArr = keysArr ? [...keysArr, ...foreigns] : foreigns;
                                 // Computed columns are read only in the results
                                 const computed = (await this.getTableColumns(paramObj)).filter(column => column.generated);
                                 remappedFields = remappedFields.map(field => {
                                    if (field.orgTable !== paramObj.table) return field;

                                    const column = computed.find(c => c.name === field.orgName);
                                    if (column) field = { ...field, generated: column.generated, generatedStorage: column.generatedStorage };
                                    return { ...field, ...columnKeys(field.orgName, indexes, foreigns) };
                                 });
                              }
                              catch (err) {
                                 reject(err);
                              }
                           }
                        }
                     }
                  }
                  catch (err) {
                     reject(err);
                  }

                  timeStop = new Date();

                  resolve({
                     duration: timeStop.getTime() - timeStart.getTime(),
                     rows: Array.isArray(queryResult) ? queryResult.some(el => Array.isArray(el)) ? [] : queryResult : false,
                     report: null,
                     fields: remappedFields,
                     keys: keysArr
                  });
               })();
            }).catch(failedStatement(query, statementIndex, statementCount, resultsArr, { client: 'firebird', hints: firebirdErrorHints }));

            resultsArr.push({ rows, report, fields, keys, duration, ...(truncated ? { truncated } : {}) });
         }
      }
      finally {
         lease.release();
      }

      const result = resultsArr.length === 1 ? resultsArr[0] : resultsArr;

      return result as unknown as T;
   }

   /** RDB$CONFIG (Firebird 4+, rows visible to administrators); otherwise the properties of the database */
   async getVariables () {
      try {
         const { rows } = await this.raw<antares.QueryResult<ConfigRow>>(
            'SELECT RDB$CONFIG_NAME, RDB$CONFIG_VALUE, RDB$CONFIG_DEFAULT, RDB$CONFIG_SOURCE FROM RDB$CONFIG ORDER BY RDB$CONFIG_NAME'
         );
         if (rows.length) return mapFirebirdConfig(rows);
      }
      catch (_) {}

      const { rows } = await this.raw<antares.QueryResult<Record<string, unknown>>>(`
         SELECT MON$PAGE_SIZE, MON$SQL_DIALECT, MON$ODS_MAJOR, MON$ODS_MINOR, MON$FORCED_WRITES, MON$SWEEP_INTERVAL,
            MON$PAGE_BUFFERS, MON$READ_ONLY, MON$RESERVE_SPACE, MON$CREATION_DATE, MON$OWNER
         FROM MON$DATABASE`);
      return mapFirebirdDatabaseInfo(rows[0] ?? {});
   }

   async getDefaultCollation (): Promise<string | null> {
      return null;
   }

   getCollations (): null[] {
      return [];
   }

   /**
    * Columns of a query without reading its rows: the stream of the driver doesn't give them. A query that can't be
    * a derived table (a CTE on old servers) gives them through its first row, the rows after it read and dropped
    */
   private async _streamFields (query: string, args: antares.QueryParams): Promise<StreamedField[]> {
      const select = query.trim().replace(/;+\s*$/, '');
      const params = { ...args, split: false, logContent: query };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result: any = await this.raw(`SELECT FIRST 0 * FROM (${select}) "ANTARES_ROWS"`, params)
         .catch(() => this.raw(select, { ...params, maxRows: 1 }));
      return (result.fields ?? []).map((field: StreamedField) => ({ name: field.name, type: field.type, length: field.length }));
   }

   async * streamRows ({ query, ...args }: { query: string } & antares.QueryParams): AsyncGenerator<RowsBatch> {
      args = { autocommit: true, ...args };
      const fields = await this._streamFields(query, args);
      this._logger({ cUid: this._cUid, content: query, level: 'query' });
      const lease = await this._connections.acquire(args);

      try {
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const stream = (lease.connection as any).queryStream(query, [], { asObject: false, highWaterMark: STREAM_BATCH_SIZE });
         let isRead = false;

         try {
            let hasRows = false;
            for await (const rows of batchRows<unknown[]>(stream)) {
               hasRows = true;
               for (const row of rows) {
                  for (let i = 0; i < row.length; i++) {
                     const value = row[i];
                     if (typeof value === 'function') row[i] = await this._readBlob(value as Parameters<FirebirdSQLClient['_readBlob']>[0]);
                  }
               }
               yield { fields, rows };
            }
            isRead = true;
            if (!hasRows) yield { fields, rows: [] };
         }
         finally {
            // Stops the fetch and frees the statement
            if (!isRead) stream.destroy();
         }
      }
      finally {
         lease.release();
      }
   }

   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   private _readBlob (read: (callback: (err: any, name: string, event: any) => void) => void) {
      return new Promise<Buffer>((resolve, reject) => {
         read((err, _name, event) => {
            if (err) return reject(err);
            const chunks: Buffer[] = [];
            event.on('data', (chunk: Buffer) => chunks.push(chunk));
            event.on('end', () => resolve(Buffer.concat(chunks)));
         });
      });
   }
}
