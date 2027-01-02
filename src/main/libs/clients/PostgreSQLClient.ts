import * as antares from 'common/interfaces/antares';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { parsePostgreSQLPlan } from 'common/libs/explain/postgresql';
import { pgTypeIdentifier } from 'common/libs/pgIdentifiers';
import { removeOuterComments } from 'common/libs/sqlUtils';
import { columnKeys } from 'common/libs/tableIndexes';
import { pgVersionFromNum } from 'common/libs/versionUtils';
import * as pg from 'pg';
import QueryStream = require('pg-query-stream');
import * as pgAst from 'pgsql-ast-parser';

import { batchRows, STREAM_BATCH_SIZE } from '../db/core/batchRows';
import { CancelQueriesCapability, DatabaseClient, DatabasesCapability, DbConfigCapability, ExplainCapability, FunctionsCapability, IdentitySyncCapability, MaterializedViewsCapability, RoutinesCapability, RowsBatch, SchemaIdentityCapability, SchemasCapability, StreamRowsCapability, TableDdlCapability, TriggerFunctionsCapability, TriggerToggleCapability, UsersCapability, UserTypesCapability } from '../db/core/contracts';
import { arrayRowsToObjects, uniqueColumnNames } from '../db/core/resultRows';
import { failedStatement } from '../db/core/scriptError';
import { startsTransaction } from '../db/core/scriptTransactions';
import { maskSecrets } from '../db/core/users';
import { whileConnected } from '../db/core/whileConnected';
import { PostgreSQLConnections, PostgreSQLParams } from '../db/engines/postgresql/PostgreSQLConnections';
import { PgRoutineDetails, PostgreSQLDdl } from '../db/engines/postgresql/PostgreSQLDdl';
import { PostgreSQLDialect } from '../db/engines/postgresql/PostgreSQLDialect';
import { mapPgSettings, nonFiniteAsText, parseReal, pgErrorHints, PgSettingRow } from '../db/engines/postgresql/PostgreSQLParsers';
import { PostgreSQLTypes, typeKinds } from '../db/engines/postgresql/PostgreSQLTypes';
import { databasePrivileges, PostgreSQLUsers, schemaPrivileges } from '../db/engines/postgresql/PostgreSQLUsers';
import { CAST_TYPE_SQL, changedRoutine, OVERLOAD_SQL, PgParameterRow, PgRoutineRow, routineInfos, routineParameters } from '../db/engines/postgresql/routineText';
import { BaseClient } from './BaseClient';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pgToString (value: any) {
   return value.toString();
}

pg.types.setTypeParser(1082, pgToString); // date
pg.types.setTypeParser(1083, pgToString); // time
pg.types.setTypeParser(1114, pgToString); // timestamp
pg.types.setTypeParser(1184, pgToString); // timestamptz
pg.types.setTypeParser(1266, pgToString); // timetz
pg.types.setTypeParser(1186, pgToString); // interval
pg.types.setTypeParser(700, parseReal); // float4
// As text: parsed, its numbers would lose the digits that JavaScript doesn't have
pg.types.setTypeParser(114, pgToString); // json
pg.types.setTypeParser(3802, pgToString); // jsonb
type TypeId = Parameters<typeof pg.types.getTypeParser>[0];
const INTERVAL_ARRAY = 1187 as TypeId; // _interval
const TEXT_ARRAY = 1009 as TypeId; // _text
pg.types.setTypeParser(INTERVAL_ARRAY, pg.types.getTypeParser(TEXT_ARRAY));
const REAL_ARRAY = 1021 as TypeId; // _float4
const parseRealArray = pg.types.getTypeParser(REAL_ARRAY);
const shortestReals = (value: unknown): unknown => Array.isArray(value) ? value.map(shortestReals) : value === null ? null : parseReal(String(value));
pg.types.setTypeParser(REAL_ARRAY, value => shortestReals(parseRealArray(value)));
// As text, like the other geometric types: that is what the server reads back
pg.types.setTypeParser(600 as TypeId, pgToString); // point
pg.types.setTypeParser(718, pgToString); // circle
// Last, over the parsers above: float4, float8 and their arrays
for (const oid of [700, 701, REAL_ARRAY, 1022] as TypeId[]) {
   const parse = pg.types.getTypeParser(oid);
   pg.types.setTypeParser(oid, value => nonFiniteAsText(parse(value)));
}
// The elements of numeric[], timestamp[], date[], timestamptz[], json[], jsonb[] and point[] as text, like the same types outside of an array
const textArray = pg.types.getTypeParser(1009 as Parameters<typeof pg.types.getTypeParser>[0]); // _text
for (const oid of [1231, 1115, 1182, 1185, 199, 3807, 1017])
   pg.types.setTypeParser(oid as Parameters<typeof pg.types.getTypeParser>[0], textArray);
/** Every array type with a parser of its own: the other ones are read as text */
const ARRAY_TYPES = [651, 1000, 1001, 1005, 1007, 1028, 1016, 1017, REAL_ARRAY, 1022, 1231, 1014, 1015, 1008, TEXT_ARRAY, 1040, 1041, 1115, 1182, 1185, INTERVAL_ARRAY, 199, 3807, 3907, 2951, 791, 1183, 1270] as TypeId[];
for (const oid of ARRAY_TYPES) {
   const parse = pg.types.getTypeParser(oid);
   // With bounds of its own, [0:1]={1,2}, that a list doesn't have: the text of the server
   pg.types.setTypeParser(oid, value => String(value).startsWith('[') ? value : parse(value));
}

// from pg-types
type builtinsTypes =
   'BOOL' |
   'BYTEA' |
   'CHAR' |
   'INT8' |
   'INT2' |
   'INT4' |
   'REGPROC' |
   'TEXT' |
   'OID' |
   'TID' |
   'XID' |
   'CID' |
   'JSON' |
   'XML' |
   'PG_NODE_TREE' |
   'SMGR' |
   'PATH' |
   'POLYGON' |
   'CIDR' |
   'FLOAT4' |
   'FLOAT8' |
   'ABSTIME' |
   'RELTIME' |
   'TINTERVAL' |
   'CIRCLE' |
   'MACADDR8' |
   'MONEY' |
   'MACADDR' |
   'INET' |
   'ACLITEM' |
   'BPCHAR' |
   'VARCHAR' |
   'DATE' |
   'TIME' |
   'TIMESTAMP' |
   'TIMESTAMPTZ' |
   'INTERVAL' |
   'TIMETZ' |
   'BIT' |
   'VARBIT' |
   'NUMERIC' |
   'REFCURSOR' |
   'REGPROCEDURE' |
   'REGOPER' |
   'REGOPERATOR' |
   'REGCLASS' |
   'REGTYPE' |
   'UUID' |
   'TXID_SNAPSHOT' |
   'PG_LSN' |
   'PG_NDISTINCT' |
   'PG_DEPENDENCIES' |
   'TSVECTOR' |
   'TSQUERY' |
   'GTSVECTOR' |
   'REGCONFIG' |
   'REGDICTIONARY' |
   'JSONB' |
   'REGNAMESPACE' |
   'REGROLE';
/** Statements returning rows, read through a cursor when their rows are limited (other commands run as usual) */
const READS_ROWS = /^\s*(?:\(\s*)*(?:SELECT|WITH|VALUES|TABLE|SHOW|EXPLAIN)\b/i;

export class PostgreSQLClient extends BaseClient implements DatabaseClient, SchemasCapability, DatabasesCapability, DbConfigCapability, CancelQueriesCapability, TableDdlCapability, MaterializedViewsCapability, TriggerToggleCapability, RoutinesCapability, FunctionsCapability, TriggerFunctionsCapability, UsersCapability, UserTypesCapability, ExplainCapability, StreamRowsCapability, IdentitySyncCapability, SchemaIdentityCapability {
   protected readonly _ddl = new PostgreSQLDdl();
   protected readonly _dialect = new PostgreSQLDialect();
   private readonly _users = new PostgreSQLUsers();
   private readonly _types = new PostgreSQLTypes();
   private _schema?: string;
   private readonly _connections: PostgreSQLConnections;
   private types: Record<string, string> = {};
   private _arrayTypes: Record<string, string> = {
      _int2: 'SMALLINT',
      _int4: 'INTEGER',
      _int8: 'BIGINT',
      _float4: 'REAL',
      _float8: 'DOUBLE PRECISION',
      _char: '"CHAR"',
      _varchar: 'CHARACTER VARYING'
   }

   _params: PostgreSQLParams;

   constructor (args: antares.ClientParams) {
      super(args);

      this._schema = null;
      this._connections = new PostgreSQLConnections(this._params, this._poolSize);

      for (const key in pg.types.builtins) {
         const builtinKey = key as builtinsTypes;
         this.types[pg.types.builtins[builtinKey]] = key;
      }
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

   _getArrayType (type: string) {
      if (Object.keys(this._arrayTypes).includes(type))
         return this._arrayTypes[type];
      return type.replace('_', '');
   }

   getDbConfig () {
      return this._connections.getDbConfig();
   }

   connect () {
      return this._connections.connect();
   }

   /** A new standalone client (used by the exporter to stream rows: end it when done) */
   getConnection () {
      return this._connections.createConnection();
   }

   getConnectionPool () {
      return this._connections.createPool();
   }

   ping () {
      return this.select('1+1').run();
   }

   destroy () {
      this._connections.destroy();
   }

   use (schema: string, connection?: pg.Client | pg.PoolClient) {
      this._schema = schema;

      if (schema) {
         const sql = `SET search_path TO ${this._id(schema)}`;

         if (connection === undefined)
            return this.raw(sql);
         else
            return connection.query(sql);
      }
   }

   getCollations (): null[] {
      return [];
   }

   async getDatabases () {
      const { rows } = await this.raw('SELECT datname FROM pg_database WHERE datistemplate = false');
      if (rows) {
         return rows.reduce((acc, cur) => {
            acc.push(cur.datname);
            return acc;
         }, [] as string[]);
      }
      else
         return [];
   }

   async getStructure (schemas: Set<string>) {
      /* eslint-disable camelcase */
      interface ShowTableResult {
         Db?: string;
         data_length: number;
         index_length: number;
         table_name: string;
         table_type: string;
         reltuples: number;
         Collation: string;
         comment: string;
      }

      interface ShowTriggersResult {
         Db?: string;
         table_name: string;
         trigger_name: string;
         enabled: boolean;
      }
      /* eslint-enable camelcase */

      const { rows: databases } = await this.raw<antares.QueryResult<{ database: string}>>('SELECT schema_name AS database FROM information_schema.schemata ORDER BY schema_name');
      // Only the routines of the requested schemas (pg_catalog alone has thousands)
      const schemaList = [...schemas].map(schema => this._dialect.quoteString(schema)).join(', ');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      type RoutineRow = Record<string, any>;
      const { rows: routines } = schemaList
         ? await this.raw<antares.QueryResult<RoutineRow>>(`SELECT * FROM information_schema.routines WHERE routine_type IN ('FUNCTION', 'PROCEDURE') AND routine_schema IN (${schemaList})`)
         : { rows: [] as RoutineRow[] };
      const { rows: overloads } = routines.length
         ? await this.raw<antares.QueryResult<{ oid: string; overload: string }>>(`
            SELECT * FROM (SELECT p.oid::text AS oid, ${OVERLOAD_SQL} AS overload FROM pg_catalog.pg_proc p
               JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN (${schemaList}) AND p.prokind <> 'a') routines
            WHERE overload IS NOT NULL
         `, { split: false })
         : { rows: [] as { oid: string; overload: string }[] };
      const overloadOf = new Map(overloads.map(({ oid, overload }) => [oid, overload]));
      // The specific name ends with the oid
      const remapRoutine = (routine: RoutineRow) => {
         const overload = overloadOf.get(/_(\d+)$/.exec(routine.specific_name)?.[1]);
         return {
            name: routine.routine_name,
            type: routine.routine_type,
            security: routine.security_type,
            ...(overload === undefined ? {} : { overload })
         };
      };
      // The server gives them in an order that changes at every save: the ones with the same name stay together
      const sortRoutines = (elements: RoutineRow[]) => elements.map(remapRoutine)
         .sort((a, b) => a.name.localeCompare(b.name) || (a.overload ?? '').localeCompare(b.overload ?? ''));
      const functions = routines.filter(routine => routine.routine_type === 'FUNCTION');
      const procedures = routines.filter(routine => routine.routine_type === 'PROCEDURE');
      // User-defined types: enums, domains, ranges and composite types (not the row types of tables), without the ones of extensions
      const { rows: userTypes } = schemaList
         ? await this.raw<antares.QueryResult<{ nspname: string; typname: string; typtype: string }>>(`
            SELECT n.nspname, t.typname, t.typtype
            FROM pg_type t
            JOIN pg_namespace n ON n.oid = t.typnamespace
            WHERE n.nspname IN (${schemaList})
            AND (t.typtype IN ('e', 'd', 'r') OR (t.typtype = 'c' AND EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c')))
            AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e')
            ORDER BY t.typname
         `)
         : { rows: [] as { nspname: string; typname: string; typtype: string }[] };

      const tablesArr: ShowTableResult[] = [];
      const triggersArr: ShowTriggersResult[] = [];

      for (const db of databases) {
         if (!schemas.has(db.database)) continue;

         let { rows: tables } = await this.raw<antares.QueryResult<ShowTableResult>>(`
            SELECT *, 
               pg_table_size(QUOTE_IDENT(t.TABLE_SCHEMA) || '.' || QUOTE_IDENT(t.TABLE_NAME))::bigint AS data_length, 
               pg_relation_size(QUOTE_IDENT(t.TABLE_SCHEMA) || '.' || QUOTE_IDENT(t.TABLE_NAME))::bigint AS index_length, 
               c.reltuples, obj_description(c.oid) AS comment 
            FROM "information_schema"."tables" AS t 
            LEFT JOIN "pg_namespace" n ON t.table_schema = n.nspname 
            LEFT JOIN "pg_class" c ON n.oid = c.relnamespace AND c.relname=t.table_name 
            WHERE t."table_schema" = ${this._str(db.database)}
            ORDER BY table_name
         `);

         let { rows: matViews } = await this.raw<antares.QueryResult<ShowTableResult>>(`
            SELECT schemaname AS schema_name,
               matviewname AS table_name,
               matviewowner AS owner,
               ispopulated AS is_populated,
               definition,
               'materializedView' AS table_type
            FROM pg_matviews
            WHERE schemaname = ${this._str(db.database)}
            ORDER BY schema_name,
               table_name;
         `);

         if (tables.length) {
            tables = tables.map(table => {
               table.Db = db.database;
               return table;
            });
            tablesArr.push(...tables);
         }

         if (matViews.length) {
            matViews = matViews.map(view => {
               view.Db = db.database;
               return view;
            });
            tablesArr.push(...matViews);
         }

         let { rows: triggers } = await this.raw<antares.QueryResult<ShowTriggersResult>>(`
            SELECT
               pg_class.relname AS table_name,
               pg_trigger.tgname AS trigger_name,
               pg_namespace.nspname AS trigger_schema,
               (pg_trigger.tgenabled != 'D')::bool AS enabled
            FROM pg_trigger
            JOIN pg_class ON pg_trigger.tgrelid = pg_class.oid
            JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
            JOIN information_schema.triggers ON information_schema.triggers.trigger_schema = pg_namespace.nspname 
               AND information_schema.triggers.event_object_table = pg_class.relname
               AND information_schema.triggers.trigger_name = pg_trigger.tgname
            WHERE trigger_schema = ${this._str(db.database)}
            GROUP BY 1, 2, 3, 4
            ORDER BY table_name
         `);

         if (triggers.length) {
            triggers = triggers.map(trigger => {
               trigger.Db = db.database;
               return trigger;
            });
            triggersArr.push(...triggers);
         }
      }

      return databases.map(db => {
         if (schemas.has(db.database)) {
            // TABLES
            const remappedTables = tablesArr.filter(table => table.Db === db.database).map(table => {
               const tableSize = Number(table.data_length) + Number(table.index_length);

               return {
                  name: table.table_name,
                  type: table.table_type === 'VIEW'
                     ? 'view'
                     : table.table_type === 'materializedView'
                        ? 'materializedView'
                        : 'table',
                  rows: table.reltuples,
                  size: tableSize,
                  collation: table.Collation,
                  comment: table.comment,
                  engine: ''
               };
            });

            // PROCEDURES
            const remappedProcedures = sortRoutines(procedures.filter(procedure => procedure.routine_schema === db.database));

            // FUNCTIONS
            const remappedFunctions = sortRoutines(functions.filter(func => func.routine_schema === db.database && func.data_type !== 'trigger'));

            // TRIGGER FUNCTIONS
            const remappedTriggerFunctions = sortRoutines(functions.filter(func => func.routine_schema === db.database && func.data_type === 'trigger'));

            // TRIGGERS
            const remappedTriggers = triggersArr.filter(trigger => trigger.Db === db.database).map(trigger => {
               return {
                  name: `${trigger.table_name}.${trigger.trigger_name}`,
                  orgName: trigger.trigger_name,
                  definer: '',
                  table: trigger.table_name,
                  sqlMode: '',
                  enabled: trigger.enabled
               };
            });

            return {
               name: db.database,
               size: remappedTables.reduce((total, { size }) => total + (Number(size) || 0), 0), // A materialized view has none
               tables: remappedTables,
               functions: remappedFunctions,
               procedures: remappedProcedures,
               triggers: remappedTriggers,
               triggerFunctions: remappedTriggerFunctions,
               schedulers: [] as null[],
               userTypes: userTypes
                  .filter(type => type.nspname === db.database)
                  .map(type => ({ name: type.typname, kind: typeKinds[type.typtype] }))
            };
         }
         else {
            return {
               name: db.database,
               size: 0,
               tables: [],
               functions: [],
               procedures: [],
               triggers: [],
               triggerFunctions: [],
               schedulers: [],
               userTypes: []
            };
         }
      });
   }

   async getTableColumns ({ schema, table }: { schema: string; table: string }, arrayRemap = true) {
      /* eslint-disable camelcase */
      interface TableColumnsResult {
         data_type: string;
         udt_name: string;
         udt_schema: string;
         domain_name: string;
         domain_schema: string;
         enum_values: string;
         column_name: string;
         table_schema: string;
         table_name: string;
         numeric_scale: number;
         numeric_precision: number;
         datetime_precision: number;
         character_maximum_length: number;
         is_nullable: string;
         ordinal_position: number;
         column_default: string;
         character_set_name: string;
         collation_name: string;
         column_comment: string;
         /** PostgreSQL 12+ */
         generation_expression?: string;
         is_identity: 'YES' | 'NO';
         attgenerated: string | null;
      }
      /* eslint-enable camelcase */

      // Table columns
      const { rows } = await this.raw<antares.QueryResult<TableColumnsResult>>(`
         WITH comments AS (
            SELECT attr.attname AS column, des.description AS comment, pgc.relname
            FROM pg_attribute AS attr, pg_description AS des, pg_class AS pgc
            WHERE pgc.oid = attr.attrelid
            AND des.objoid = pgc.oid
            AND pg_table_is_visible(pgc.oid)
            AND attr.attnum = des.objsubid
         )
         SELECT cols.*, comments.comment AS column_comment,
            (SELECT string_agg(quote_literal(e.enumlabel), ',' ORDER BY e.enumsortorder)
               FROM pg_enum e
               JOIN pg_type et ON et.oid = e.enumtypid
               JOIN pg_namespace en ON en.oid = et.typnamespace
               WHERE cols.data_type = 'USER-DEFINED' AND et.typname = cols.udt_name AND en.nspname = cols.udt_schema
            ) AS enum_values,
            -- 's' stored, 'v' virtual (PostgreSQL 18): pg_attribute.attgenerated exists from PostgreSQL 12
            (SELECT to_jsonb(a) ->> 'attgenerated' FROM pg_attribute a
               WHERE a.attrelid = (quote_ident(cols.table_schema) || '.' || quote_ident(cols.table_name))::regclass
               AND a.attname = cols.column_name
            ) AS attgenerated
         FROM "information_schema"."columns" AS cols
         LEFT JOIN comments ON comments.column = cols.column_name AND comments.relname = cols.table_name
         WHERE cols.table_schema = ${this._str(schema)}
         AND cols.table_name = ${this._str(table)}
         ORDER BY "ordinal_position" ASC
      `);

      return rows.map(field => {
         let type = field.data_type.toUpperCase();
         const isArray = type === 'ARRAY';

         if (field.domain_name) // information_schema reports the base type of domains
            type = pgTypeIdentifier(field.domain_schema, field.domain_name, field.table_schema);
         else if (isArray && arrayRemap)
            type = this._getArrayType(field.udt_name).toUpperCase();
         else if (type === 'USER-DEFINED') // Enums, domains, extension types: the real name, usable in ALTER COLUMN ... TYPE
            type = pgTypeIdentifier(field.udt_schema, field.udt_name, field.table_schema);

         return {
            name: field.column_name,
            key: null as null,
            type,
            /** Labels of enum columns, quoted and comma separated like the MySQL ENUM ones */
            enumValues: field.enum_values || undefined,
            isArray,
            schema: field.table_schema,
            table: field.table_name,
            numScale: field.numeric_scale,
            numPrecision: field.numeric_precision,
            datePrecision: field.datetime_precision,
            charLength: field.character_maximum_length,
            nullable: field.is_nullable.includes('YES'),
            unsigned: null as null,
            zerofill: null as null,
            order: field.ordinal_position,
            default: field.column_default,
            charset: field.character_set_name,
            collation: field.collation_name,
            autoIncrement: false,
            onUpdate: null as null,
            comment: field.column_comment,
            ...field.is_identity === 'YES' ? { isIdentity: true } : {},
            ...field.attgenerated
               ? { generated: field.generation_expression, generatedStorage: field.attgenerated === 'v' ? 'VIRTUAL' as const : 'STORED' as const }
               : {}
         };
      });
   }

   async getTableApproximateCount ({ schema, table }: { schema: string; table: string }): Promise<number> {
      const { rows } = await this.raw(`
         SELECT c.reltuples AS count
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relname = ${this.dialect.quoteString(table)} AND n.nspname = ${this.dialect.quoteString(schema)}
      `);

      // reltuples is -1 for tables never vacuumed or analyzed (PostgreSQL 14+): no estimate
      return rows.length ? Math.max(Number(rows[0].count), 0) : 0;
   }

   async syncIdentities ({ schema, table, columns }: { schema: string; table: string; columns: string[] }) {
      const target = `${this._id(schema)}.${this._id(table)}`;
      for (const column of columns) {
         // Serial and identity columns alike; never backwards (a sequence not used yet has no last value)
         await this.raw(`
            SELECT setval(seq, top)
            FROM (
               SELECT pg_get_serial_sequence(${this._str(target)}, ${this._str(column)})::regclass AS seq,
                  (SELECT MAX(${this._id(column)})::bigint FROM ${target}) AS top
            ) AS ids
            WHERE seq IS NOT NULL AND top IS NOT NULL AND top > COALESCE(pg_sequence_last_value(seq), 0)
         `);
      }
   }

   async getTableOptions ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface TableOptionsResult {
         table_name: string;
         table_type: string;
         reltuples: string;
         data_length: number;
         index_length: number;
         Collation: string;
         comment: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<TableOptionsResult>>(`
         SELECT *, 
            pg_table_size(QUOTE_IDENT(t.TABLE_SCHEMA) || '.' || QUOTE_IDENT(t.TABLE_NAME))::bigint AS data_length, 
            pg_relation_size(QUOTE_IDENT(t.TABLE_SCHEMA) || '.' || QUOTE_IDENT(t.TABLE_NAME))::bigint AS index_length, 
            c.reltuples, obj_description(c.oid) AS comment 
         FROM "information_schema"."tables" AS t 
         LEFT JOIN "pg_namespace" n ON t.table_schema = n.nspname 
         LEFT JOIN "pg_class" c ON n.oid = c.relnamespace AND c.relname=t.table_name 
         WHERE t."table_schema" = ${this._str(schema)}
         AND table_name = ${this._str(table)}
      `);

      if (rows.length) {
         return {
            name: rows[0].table_name,
            type: rows[0].table_type === 'VIEW' ? 'view' : 'table',
            rows: rows[0].reltuples,
            size: +rows[0].data_length + +rows[0].index_length,
            collation: rows[0].Collation,
            comment: rows[0].comment,
            engine: ''
         };
      }
      return {};
   }

   async getTableIndexes ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface ShowIntexesResult {
         constraint_name: string;
         column_name: string;
         constraint_type: string;
         index_where: string | null;
      }
      /* eslint-enable camelcase */

      // if (schema !== 'public')
      await this.use(schema);

      const { rows } = await this.raw<antares.QueryResult<ShowIntexesResult>>(`WITH ndx_list AS (
         SELECT pg_index.indexrelid, pg_class.oid
         FROM pg_index, pg_class
         WHERE pg_class.relname = ${this._str(table)} AND pg_class.oid = pg_index.indrelid), ndx_cols AS (
         SELECT pg_class.relname, k.col_ndx, k.col_pos, CASE i.indisprimary WHEN TRUE THEN 'PRIMARY' ELSE CASE i.indisunique WHEN TRUE THEN 'UNIQUE' ELSE 'INDEX' END END AS CONSTRAINT_TYPE, pg_get_expr(i.indpred, i.indrelid) AS INDEX_WHERE, pg_class.oid
         FROM pg_class
         JOIN pg_index i ON (pg_class.oid = i.indexrelid)
         JOIN ndx_list ON (pg_class.oid = ndx_list.indexrelid)
         CROSS JOIN LATERAL UNNEST(i.indkey) WITH ORDINALITY AS k(col_ndx, col_pos)
         WHERE pg_table_is_visible(pg_class.oid))
         SELECT ndx_cols.relname AS CONSTRAINT_NAME, ndx_cols.CONSTRAINT_TYPE, a.attname AS COLUMN_NAME, ndx_cols.INDEX_WHERE
         FROM pg_attribute a
         JOIN ndx_cols ON (a.attnum = ndx_cols.col_ndx)
         JOIN ndx_list ON (ndx_list.oid = a.attrelid AND ndx_list.indexrelid = ndx_cols.oid)
         ORDER BY ndx_cols.relname, ndx_cols.col_pos
      `);

      return rows.map(row => {
         return {
            name: row.constraint_name,
            column: row.column_name,
            type: row.constraint_type,
            ...(row.index_where ? { where: row.index_where } : {})
         };
      });
   }

   async getTableByIDs (ids: string) {
      if (!ids) return;

      const { rows } = await this.raw<antares.QueryResult<{tableid: number; relname: string; schemaname: string}>>(`
         SELECT relid AS tableid, relname, schemaname FROM pg_statio_all_tables WHERE relid IN (${ids}) 
         UNION
         SELECT pg_class.oid AS tableid,relname, nspname AS schemaname FROM pg_class JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace WHERE pg_class.oid IN (${ids})
      `);

      return rows.reduce((acc, curr) => {
         acc[curr.tableid] = {
            table: curr.relname,
            schema: curr.schemaname
         };
         return acc;
      }, {} as {table: string; schema: string}[]);
   }

   async getTableDll ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface SequenceRecord {
         sequence_catalog: string;
         sequence_schema: string;
         sequence_name: string;
         data_type: string;
         numeric_precision: number;
         numeric_precision_radix: number;
         numeric_scale: number;
         start_value: string;
         minimum_value: string;
         maximum_value: string;
         increment: string;
         cycle_option: string;
      }
      /* eslint-enable camelcase */

      let createSql = '';
      const sequences = [];
      const columnsSql = [];
      const arrayTypes: Record<string, string> = {
         _int2: 'smallint',
         _int4: 'integer',
         _int8: 'bigint',
         _float4: 'real',
         _float8: 'double precision',
         _char: '"char"',
         _varchar: 'character varying'
      };

      // Table columns
      const { rows } = await this.raw(`
         SELECT * 
         FROM "information_schema"."columns" 
         WHERE "table_schema" = ${this._str(schema)} 
         AND "table_name" = ${this._str(table)} 
         ORDER BY "ordinal_position" ASC
      `, { schema: 'information_schema' });

      if (!rows.length) return '';

      const indexes = await this.getTableIndexes({ schema, table });
      const primaryKey = indexes
         .filter(i => i.type === 'PRIMARY')
         .reduce((acc, cur) => {
            if (!Object.keys(acc).length) {
               cur.column = `${this._id(cur.column)}`;
               acc = cur;
            }
            else
               acc.column += `, ${this._id(cur.column)}`;
            return acc;
         }, {} as { name: string; column: string; type: string});

      const remappedIndexes = indexes
         .filter(i => i.type !== 'PRIMARY')
         .reduce((acc, cur) => {
            const existingIndex = acc.findIndex(i => i.name === cur.name);

            if (existingIndex >= 0)
               acc[existingIndex].column += `, ${this._id(cur.column)}`;
            else {
               cur.column = `${this._id(cur.column)}`;
               acc.push(cur);
            }

            return acc;
         }, [] as { name: string; column: string; type: string; where?: string }[]);

      for (const column of rows) {
         let fieldType = column.data_type;
         if (column.domain_name) fieldType = this._types.qualified(column.domain_schema, column.domain_name);
         else if (fieldType === 'USER-DEFINED') fieldType = this._types.qualified(column.udt_schema, column.udt_name);
         else if (fieldType === 'ARRAY') {
            if (Object.keys(arrayTypes).includes(fieldType))
               fieldType = arrayTypes[column.udt_name] + '[]';
            else
               fieldType = column.udt_name.replaceAll('_', '') + '[]';
         }

         const columnArr = [
            `${this._id(column.column_name)}`,
            `${fieldType}${column.character_maximum_length && !column.domain_name ? `(${column.character_maximum_length})` : ''}`
         ];

         if (column.column_default) {
            columnArr.push(`DEFAULT ${column.column_default}`);
            if (column.column_default.includes('nextval')) {
               const sequenceName = column.column_default.split('\'')[1];
               sequences.push(sequenceName);
            }
         }
         if (column.is_nullable === 'NO') columnArr.push('NOT NULL');

         columnsSql.push(columnArr.join(' '));
      }

      if (primaryKey)
         columnsSql.push(`CONSTRAINT ${this._id(primaryKey.name)} PRIMARY KEY (${primaryKey.column})`);

      // Table sequences
      for (let sequence of sequences) {
         if (sequence.includes('.')) sequence = sequence.split('.')[1];

         const { rows } = await this.select('*')
            .schema('information_schema')
            .from('sequences')
            .where({ sequence_schema: `= ${this._str(schema)}`, sequence_name: `= ${this._str(sequence)}` })
            .run<SequenceRecord>();

         if (rows.length) {
            createSql += `CREATE SEQUENCE ${this._id(schema)}.${this._id(sequence)}
   START WITH ${rows[0].start_value}
   INCREMENT BY ${rows[0].increment}
   MINVALUE ${rows[0].minimum_value}
   MAXVALUE ${rows[0].maximum_value}
   CACHE 1;\n\n`;
         }
      }

      // Table create
      createSql += `CREATE TABLE ${this._id(schema)}.${this._id(table)}(
   ${columnsSql.join(',\n   ')}
);\n`;

      // Table indexes
      createSql += '\n';

      for (const index of remappedIndexes) {
         if (index.type !== 'PRIMARY')
            createSql += `CREATE ${index.type}${index.type === 'UNIQUE' ? ' INDEX' : ''} ${this._id(index.name)} ON ${this._id(schema)}.${this._id(table)} (${index.column})${index.where ? ` WHERE ${index.where}` : ''};\n`;
      }

      return createSql;
   }

   async getKeyUsage ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface KeyResult {
         table_schema: string;
         table_name: string;
         column_name: string;
         ordinal_position: number;
         position_in_unique_constraint: number;
         constraint_name: string;
         foreign_table_schema: string;
         foreign_table_name: string;
         foreign_column_name: string;
         update_rule: string;
         delete_rule: string;
      }
      /* eslint-enable camelcase */

      // From the catalog: information_schema pairs the columns only by the name of the constraint, that several tables can use
      const action = (column: string) => `CASE c.${column} WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT' WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL' WHEN 'd' THEN 'SET DEFAULT' END`;
      const { rows } = await this.raw<antares.QueryResult<KeyResult>>(`
         SELECT
            n.nspname AS table_schema,
            c.conname AS constraint_name,
            t.relname AS table_name,
            a.attname AS column_name,
            array_position(i.indkey::int2[], fk.ref_attnum)::int + 1 AS position_in_unique_constraint,
            fk.position::int AS ordinal_position,
            rn.nspname AS foreign_table_schema,
            rt.relname AS foreign_table_name,
            ra.attname AS foreign_column_name,
            ${action('confupdtype')} AS update_rule,
            ${action('confdeltype')} AS delete_rule
         FROM pg_catalog.pg_constraint c
         JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
         JOIN pg_catalog.pg_class rt ON rt.oid = c.confrelid
         JOIN pg_catalog.pg_namespace rn ON rn.oid = rt.relnamespace
         CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS fk(attnum, ref_attnum, position)
         JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = fk.attnum
         JOIN pg_catalog.pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = fk.ref_attnum
         LEFT JOIN pg_catalog.pg_index i ON i.indexrelid = c.conindid
         WHERE c.contype = 'f' AND n.nspname = ${this._str(schema)} AND t.relname = ${this._str(table)}
         -- The ones added by the server for each partition of the referenced table (conparentid: PostgreSQL 11)
         AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_constraint parent
            WHERE parent.conrelid = c.conrelid AND parent.oid::text = to_jsonb(c) ->> 'conparentid'
         )
         ORDER BY c.conname, fk.position
      `);

      return rows.map(field => {
         return {
            schema: field.table_schema,
            table: field.table_name,
            field: field.column_name,
            position: field.ordinal_position,
            constraintPosition: field.position_in_unique_constraint,
            constraintName: field.constraint_name,
            refSchema: field.foreign_table_schema,
            refTable: field.foreign_table_name,
            refField: field.foreign_column_name,
            onUpdate: field.update_rule,
            onDelete: field.delete_rule
         };
      });
   }

   async getUsers () {
      const { rows } = await this.raw('SELECT *  FROM pg_catalog.pg_user');

      return rows.map(row => {
         return {
            name: row.username,
            host: row.host,
            password: row.passwd
         } as {name: string; host: string; password: string};
      });
   }

   /** Connected role and server version: they decide which roles and attributes it can manage */
   private async _usersContext () {
      const { rows: [current] } = await this.raw('SELECT r.*, current_setting(\'server_version_num\')::int AS version FROM pg_roles r WHERE r.rolname = current_user');
      const version = Number(current.version);
      const isSuper = !!current.rolsuper;

      return {
         current,
         version,
         isSuper,
         canManage: isSuper || !!current.rolcreaterole,
         // PostgreSQL 16+: CREATEROLE roles grant only the attributes they have, and alter only roles they administer
         canGrant: (column: string) => isSuper || (version >= 160000 && !!current[column])
      };
   }

   async getUsersManagementInfo (): Promise<antares.UsersManagementInfo> {
      const { current, version, canManage, canGrant } = await this._usersContext();
      const canGrantCreateDb = canGrant('rolcreatedb') || (canManage && version < 160000);

      const attributes: antares.UserAttributeDefinition[] = [
         { name: 'canLogin', type: 'boolean', group: 'account', default: true },
         { name: 'superuser', type: 'boolean', group: 'account', default: false, disabled: !canGrant('rolsuper') },
         { name: 'createDb', type: 'boolean', group: 'account', default: false, disabled: !canGrantCreateDb },
         { name: 'createRole', type: 'boolean', group: 'account', default: false, disabled: !canManage },
         { name: 'inherit', type: 'boolean', group: 'account', default: true },
         { name: 'replication', type: 'boolean', group: 'account', default: false, disabled: !canGrant('rolreplication') }
      ];
      if ('rolbypassrls' in current) // 9.5+
         attributes.push({ name: 'bypassRls', type: 'boolean', group: 'account', default: false, disabled: !canGrant('rolbypassrls') });
      attributes.push(
         { name: 'connectionLimit', type: 'number', group: 'limits', default: -1, min: -1 },
         { name: 'validUntil', type: 'datetime', group: 'limits', default: null }
      );

      const { rows: databases } = await this.raw('SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY datname');
      const { rows: schemas } = await this.raw('SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE \'pg\\_%\' AND nspname <> \'information_schema\' ORDER BY nspname');
      const { rows: roles } = await this.raw('SELECT rolname FROM pg_roles ORDER BY rolname');

      return {
         currentUser: { name: current.rolname },
         canManage,
         hasHost: false,
         canRename: true,
         passwordRequired: false,
         attributes,
         globalPrivileges: [],
         scopes: [
            { name: 'database', objects: databases.map(row => row.datname), privileges: databasePrivileges },
            { name: 'schema', objects: schemas.map(row => row.nspname), privileges: schemaPrivileges }
         ],
         roles: roles.map(row => row.rolname)
      };
   }

   async getUsersList (): Promise<antares.UserAccount[]> {
      const { current, version, isSuper, canManage } = await this._usersContext();
      const isAdmin = version >= 160000 ? 'pg_has_role(current_user, r.oid, \'MEMBER WITH ADMIN OPTION\')' : 'false';
      const { rows } = await this.raw(`SELECT r.rolname, r.rolcanlogin, r.rolsuper, ${isAdmin} AS is_admin FROM pg_roles r WHERE r.rolname NOT LIKE 'pg\\_%' ORDER BY r.rolname`);

      return rows.map(row => {
         let editable = row.rolname === current.rolname;
         if (isSuper) editable = true;
         else if (canManage) editable = editable || (version >= 160000 ? !!row.is_admin : !row.rolsuper);

         return { name: row.rolname, editable, disabled: !row.rolcanlogin };
      });
   }

   async getUserDetails (user: antares.UserIdentity): Promise<antares.UserDetails> {
      const name = this._dialect.quoteString(user.name);
      const role = `(SELECT oid FROM pg_roles WHERE rolname = ${name})`;

      const { rows: [row] } = await this.raw(`
         SELECT r.*, CASE WHEN r.rolvaliduntil IS NULL OR r.rolvaliduntil = 'infinity' THEN NULL
            ELSE to_char(r.rolvaliduntil, 'YYYY-MM-DD HH24:MI:SS') END AS valid_until
         FROM pg_roles r WHERE r.rolname = ${name}`);
      if (!row) throw new Error(`Role ${user.name} not found`);

      const { rows: databases } = await this.raw(`SELECT d.datname AS object, a.privilege_type AS privilege FROM pg_database d, aclexplode(d.datacl) a WHERE a.grantee = ${role} ORDER BY 1, 2`);
      const { rows: schemas } = await this.raw(`SELECT n.nspname AS object, a.privilege_type AS privilege FROM pg_namespace n, aclexplode(n.nspacl) a WHERE a.grantee = ${role} ORDER BY 1, 2`);
      const { rows: roles } = await this.raw(`SELECT b.rolname FROM pg_auth_members m JOIN pg_roles b ON b.oid = m.roleid WHERE m.member = ${role} ORDER BY 1`);

      const byObject = (rows: { object: string; privilege: string }[]) => rows.reduce<Record<string, string[]>>((acc, { object, privilege }) => ({
         ...acc,
         [object]: [...(acc[object] ?? []), privilege]
      }), {});

      return {
         name: row.rolname,
         attributes: this._users.attributesOfRow(row),
         globalPrivileges: [],
         privileges: { database: byObject(databases), schema: byObject(schemas) },
         roles: roles.map(r => r.rolname)
      };
   }

   /**
    * Runs statements as one multi-statement query: PostgreSQL applies all of them or none.
    * `separately`: one query per statement, for statements refused inside a transaction block
    */
   private async _runStatements (statements: string[], { password, schema, separately }: { password?: string; schema?: string; separately?: boolean } = {}) {
      if (!statements.length) return;

      const sql = statements.join(';\n');
      const secrets = password ? [this._dialect.quoteString(password)] : [];
      this._logger({ cUid: this._cUid, content: maskSecrets(sql, secrets), level: 'query' });

      const lease = await this._connections.acquire();
      try {
         if (schema) await this.use(schema, lease.connection);
         for (const query of separately ? statements : [sql])
            await lease.connection.query(query);
      }
      finally {
         lease.release();
      }
   }

   async createUser (params: antares.SaveUserParams) {
      await this._runStatements(this._users.createUser(params), { password: params.password });
   }

   async alterUser (params: antares.SaveUserParams) {
      await this._runStatements(this._users.alterUser(params), { password: params.password });
   }

   async dropUser (user: antares.UserIdentity) {
      await this._runStatements(this._users.dropUser(await this.getUserDetails(user)));
   }

   private async _getUserTypeRow (schema: string, userType: string) {
      const { rows: [row] } = await this.raw(`
         SELECT t.oid, t.typname, t.typtype, t.typnotnull, t.typdefault,
            format_type(t.typbasetype, t.typtypmod) AS base_type,
            (SELECT format_type(r.rngsubtype, NULL) FROM pg_range r WHERE r.rngtypid = t.oid) AS subtype,
            obj_description(t.oid, 'pg_type') AS comment
         FROM pg_type t
         JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = ${this._dialect.quoteString(schema)} AND t.typname = ${this._dialect.quoteString(userType)}
      `, { schema });

      if (!row || !typeKinds[row.typtype]) throw new Error(`Type ${schema}.${userType} not found`);
      return row;
   }

   /** Types are read with the search path of their schema: format_type() does not qualify the types of that schema */
   async getUserTypeInformations ({ schema, userType }: { schema: string; userType: string }): Promise<antares.UserTypeDetails> {
      const row = await this._getUserTypeRow(schema, userType);
      const kind = typeKinds[row.typtype];
      const details: antares.UserTypeDetails = {
         schema,
         name: row.typname,
         kind,
         comment: row.comment || '',
         values: [],
         attributes: [],
         baseType: kind === 'domain' ? row.base_type : kind === 'range' ? row.subtype : '',
         notNull: kind === 'domain' ? !!row.typnotnull : false,
         default: kind === 'domain' ? row.typdefault || '' : '',
         checks: []
      };

      if (kind === 'enum') {
         const { rows } = await this.raw(`SELECT enumlabel FROM pg_enum WHERE enumtypid = ${row.oid} ORDER BY enumsortorder`);
         details.values = rows.map(r => ({ name: r.enumlabel, oldName: r.enumlabel }));
      }
      else if (kind === 'composite') {
         const { rows } = await this.raw(`
            SELECT a.attname, format_type(a.atttypid, a.atttypmod) AS type
            FROM pg_attribute a
            JOIN pg_type t ON t.typrelid = a.attrelid
            WHERE t.oid = ${row.oid} AND a.attnum > 0 AND NOT a.attisdropped
            ORDER BY a.attnum
         `, { schema });
         details.attributes = rows.map(r => ({ name: r.attname, type: r.type, oldName: r.attname }));
      }
      else if (kind === 'domain') {
         const { rows } = await this.raw(`SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contypid = ${row.oid} AND contype = 'c' ORDER BY conname`);
         details.checks = rows.map(r => ({ name: r.conname, clause: this._types.checkClause(r.definition), oldName: r.conname }));
      }

      return details;
   }

   async createUserType (params: antares.UserTypeDetails) {
      await this._runStatements(this._types.createType(params), { schema: params.schema });
   }

   async alterUserType (params: antares.AlterUserTypeParams) {
      const statements = this._types.alterType(params);
      // Before PostgreSQL 12 ALTER TYPE ... ADD VALUE can not run inside a transaction block
      const separately = !this.isServerVersionInRange({ minVersion: '12' }) && statements.some(sql => / ADD VALUE /.test(sql));
      await this._runStatements(statements, { schema: params.original.schema, separately });
   }

   async dropUserType ({ schema, userType }: { schema: string; userType: string }) {
      const row = await this._getUserTypeRow(schema, userType);
      await this._runStatements([this._types.dropType({ schema, name: row.typname, kind: typeKinds[row.typtype] })]);
   }

   async getSchemaIdentity ({ schema }: { schema: string }) {
      const { rows } = await this.raw<antares.QueryResult<{ started: string; database: string }>>(
         'SELECT extract(epoch FROM pg_postmaster_start_time())::text AS started, current_database()::text AS database'
      );
      return JSON.stringify([rows[0].started, rows[0].database, schema]);
   }

   async createDatabase (params: { name: string }) {
      return await this.raw(this._ddl.createDatabase(params));
   }

   async createSchema (params: {name: string}) {
      return await this.raw(this._ddl.createSchema(params));
   }

   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   async alterSchema (params: {name: string}): Promise<void> {
      return null;
   }

   async dropSchema (params: { database: string }) {
      return await this.raw(this._ddl.dropSchema(params));
   }

   // The search path of the connection running the DDL is the table schema: user-defined types of that schema are not qualified
   async createTable (params: antares.CreateTableParams) {
      return await this.raw(this._ddl.createTable(params), { schema: params.schema });
   }

   async alterTable (params: antares.AlterTableParams) {
      return await this.raw(this._ddl.alterTable(params), { schema: params.schema });
   }

   async duplicateTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.duplicateTable(params));
   }

   async truncateTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.truncateTable(params));
   }

   async dropTable (params: { schema: string; table: string }) {
      return await this.raw(this._ddl.dropTable(params));
   }

   async getViewInformations ({ schema, view }: { schema: string; view: string }) {
      const sql = `SELECT "definition" FROM "pg_views" WHERE "viewname"=${this._str(view)} AND "schemaname"=${this._str(schema)}`;
      const results = await this.raw(sql);

      return results.rows.map(row => {
         return {
            algorithm: '',
            definer: '',
            security: '',
            updateOption: '',
            sql: row.definition,
            name: view
         };
      })[0];
   }

   async getMaterializedViewInformations ({ schema, view }: { schema: string; view: string }) {
      const sql = `SELECT "definition" FROM "pg_matviews" WHERE "matviewname"=${this._str(view)} AND "schemaname"=${this._str(schema)}`;
      const results = await this.raw(sql);

      return results.rows.map(row => {
         return {
            algorithm: '',
            definer: '',
            security: '',
            updateOption: '',
            sql: row.definition,
            name: view
         };
      })[0];
   }

   async dropView (params: { schema: string; view: string }) {
      return await this.raw(this._ddl.dropView(params));
   }

   async dropMaterializedView (params: { schema: string; view: string }) {
      return await this.raw(this._ddl.dropMaterializedView(params));
   }

   async alterView (params: { view: antares.AlterViewParams }) {
      return await this.raw(this._ddl.alterView(params));
   }

   async alterMaterializedView ({ view }: { view: antares.AlterViewParams }) {
      // PostgreSQL can't replace the query of a materialized view: validate the new definition
      // on a temporary copy, then drop and recreate it (same approach as alterTrigger/alterRoutine)
      const tempName = `Antares_${view.name}_tmp`;

      await this.createMaterializedView({ ...view, name: tempName });
      await this.dropMaterializedView({ schema: view.schema, view: tempName });
      await this.dropMaterializedView({ schema: view.schema, view: view.oldName });
      return await this.createMaterializedView(view);
   }

   async createView (params: antares.CreateViewParams) {
      return await this.raw(this._ddl.createView(params));
   }

   async createMaterializedView (params: antares.CreateViewParams) {
      return await this.raw(this._ddl.createMaterializedView(params));
   }

   async getTriggerInformations ({ schema, trigger }: { schema: string; trigger: string }) {
      const [table, triggerName] = trigger.split('.');

      const results = await this.raw(`
         SELECT
            information_schema.triggers.event_object_schema AS table_schema,
            information_schema.triggers.event_object_table AS table_name,
            information_schema.triggers.trigger_schema,
            information_schema.triggers.trigger_name,
            string_agg(event_manipulation, ',') AS EVENT,
            action_timing AS activation,
            action_condition AS condition,
            action_statement AS definition,
            (pg_trigger.tgenabled != 'D')::bool AS enabled
         FROM pg_trigger
         JOIN pg_class ON pg_trigger.tgrelid = pg_class.oid
         JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
         JOIN information_schema.triggers ON pg_namespace.nspname = information_schema.triggers.trigger_schema
            AND pg_class.relname = information_schema.triggers.event_object_table
         WHERE trigger_schema = ${this._str(schema)}
         AND trigger_name = ${this._str(triggerName)}
         AND event_object_table = ${this._str(table)}
         GROUP BY 1,2,3,4,6,7,8,9
         ORDER BY table_schema,
                  table_name
      `);

      return results.rows.map(row => {
         return {
            sql: row.definition,
            name: row.trigger_name,
            table: row.table_name,
            event: [...new Set(row.event.split(','))],
            activation: row.activation
         };
      })[0];
   }

   async dropTrigger (params: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.dropTrigger(params));
   }

   async alterTrigger ({ trigger } : {trigger: antares.AlterTriggerParams}) {
      const tempTrigger = Object.assign({}, trigger);
      tempTrigger.name = `Antares_${tempTrigger.name}_tmp`;

      try {
         await this.createTrigger(tempTrigger);
         await this.dropTrigger({ schema: trigger.schema, trigger: `${tempTrigger.table}.${tempTrigger.name}` });
         await this.dropTrigger({ schema: trigger.schema, trigger: `${trigger.table}.${trigger.oldName}` });
         await this.createTrigger(trigger);
      }
      catch (err) {
         return Promise.reject(err);
      }
   }

   async createTrigger (params: antares.CreateTriggerParams) {
      return await this.raw(this._ddl.createTrigger(params), { split: false });
   }

   async enableTrigger (params: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.enableTrigger(params), { split: false });
   }

   async disableTrigger (params: { schema: string; trigger: string }) {
      return await this.raw(this._ddl.disableTrigger(params), { split: false });
   }

   async getRoutineInformations ({ schema, routine, overload }: { schema: string; routine: string; overload?: string }) {
      return await this._routineInformations('p', schema, routine, overload);
   }

   /** Procedures ('p') and functions ('f'). The signature, or the overload of the structure, tells which one of the routines with this name */
   private async _readRoutine (kind: 'f' | 'p', schema: string, name: string, { signature, overload }: { signature?: string; overload?: string } = {}) {
      const { rows: [routine] } = await this.raw<antares.QueryResult<PgRoutineRow>>(`
         SELECT p.oid::text AS oid, pg_get_functiondef(p.oid) AS definition, quote_ident(n.nspname) || '.' || quote_ident(p.proname) AS qualified, pg_get_function_arguments(p.oid) AS arguments,
            pg_get_function_identity_arguments(p.oid) AS signature, pg_get_function_result(p.oid) AS result,
            format_type(p.prorettype, NULL) AS return_type, t.typnamespace = 'pg_catalog'::regnamespace AS is_builtin_type, p.proretset AS returns_set, obj_description(p.oid, 'pg_proc') AS comment
         FROM pg_catalog.pg_proc p
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
         JOIN pg_catalog.pg_type t ON t.oid = p.prorettype
         WHERE p.prokind IN (${kind === 'p' ? '\'p\'' : '\'f\', \'w\''}) AND p.proname = ${this._str(name)} AND n.nspname = ${this._str(schema)}
            ${signature === undefined ? '' : `AND pg_get_function_identity_arguments(p.oid) = ${this._str(signature)}`}
            ${overload === undefined ? '' : `AND ${OVERLOAD_SQL} = ${this._str(overload)}`}
         ORDER BY p.oid LIMIT 1
      `, { schema });
      if (!routine) return null;

      const { rows: parameters } = await this.raw<antares.QueryResult<PgParameterRow>>(`
         SELECT a.name AS parameter_name, COALESCE(a.mode, 'i') AS parameter_mode, format_type(a.type, NULL) AS data_type, t.typnamespace = 'pg_catalog'::regnamespace AS is_builtin_type,
            pg_get_function_arg_default(p.oid, a.position::int) AS parameter_default, ${CAST_TYPE_SQL} AS cast_type
         FROM pg_catalog.pg_proc p
         CROSS JOIN LATERAL unnest(COALESCE(p.proallargtypes, p.proargtypes::oid[]), p.proargmodes, p.proargnames) WITH ORDINALITY AS a(type, mode, name, position)
         JOIN pg_catalog.pg_type t ON t.oid = a.type
         WHERE p.oid = ${routine.oid}
         ORDER BY a.position
      `, { schema });
      return { routine, parameters: routineParameters(parameters) };
   }

   private _missingRoutine (name: string) {
      return new Error(`"${name}" doesn't exist anymore, or its parameters are changed`);
   }

   /** Routines with a name, the overload is null for a single one */
   private async _overloads (kind: 'f' | 'p', schema: string, name: string) {
      const { rows } = await this.raw<antares.QueryResult<{ oid: string; overload: string | null }>>(`
         SELECT p.oid::text AS oid, ${OVERLOAD_SQL} AS overload FROM pg_catalog.pg_proc p
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = ${this._str(schema)} AND p.proname = ${this._str(name)} AND p.prokind IN (${kind === 'p' ? '\'p\'' : '\'f\', \'w\''})
      `, { split: false });
      return rows;
   }

   /** Saves a routine and tells which one it is among the ones with its name: the one with `oid`, or the one that wasn't there */
   private async _saveRoutine (kind: 'f' | 'p', { schema, name }: { schema: string; name: string }, save: () => Promise<unknown>, oid?: string): Promise<antares.SavedRoutine> {
      const before = new Set((await this._overloads(kind, schema, name)).map(routine => routine.oid));
      await save();
      const after = await this._overloads(kind, schema, name);
      const saved = after.find(routine => routine.oid === oid) ?? after.find(routine => !before.has(routine.oid));
      return { overload: saved?.overload ?? undefined };
   }

   /** Always with its parameters: the old servers don't tell a function from a procedure by the name alone */
   private async _dropRoutine (kind: 'f' | 'p', schema: string, name: string, overload?: string) {
      if (overload === undefined && (await this._overloads(kind, schema, name)).length > 1)
         throw new Error(`There is more than one "${name}": refresh the structure to choose which one to delete`);
      const found = await this._readRoutine(kind, schema, name, { overload });
      if (!found) throw this._missingRoutine(name);
      return await this.raw(this._ddl.dropRoutine(kind, found.routine), { schema, split: false });
   }

   private async _routineInformations (kind: 'f' | 'p', schema: string, name: string, overload?: string) {
      const found = await this._readRoutine(kind, schema, name, { overload });
      if (!found && overload !== undefined) throw this._missingRoutine(name);
      if (!found) {
         return {
            definer: null as null,
            sql: '',
            parameters: [] as antares.FunctionParam[],
            name,
            comment: '',
            security: 'DEFINER',
            deterministic: false,
            dataAccess: 'CONTAINS SQL'
         };
      }
      return {
         definer: '',
         parameters: found.parameters,
         name,
         comment: found.routine.comment ?? '',
         deterministic: null as null,
         dataAccess: null as null,
         ...routineInfos(found.routine)
      };
   }

   /** Changes only the edited parts. It's one text, that the server runs as a transaction: if it's refused, all stays as it was */
   private async _alterRoutine (kind: 'f' | 'p', routine: antares.AlterRoutineParams | antares.AlterFunctionParams) {
      const { schema, name, oldName = name } = routine;
      const found = await this._readRoutine(kind, schema, oldName, { signature: routine.signature });
      if (!found) throw this._missingRoutine(oldName);

      const change = changedRoutine(found.routine, found.parameters, routine, name => this._id(name));
      const { rows: [details] } = change.isReplaced
         ? { rows: [null] }
         : await this.raw<antares.QueryResult<PgRoutineDetails>>(`
            SELECT CASE WHEN p.proowner <> (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user) THEN p.proowner::regrole::text END AS owner,
               p.proacl IS NOT NULL AS has_grants,
               (SELECT string_agg(CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END || CASE WHEN a.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END, E'\\n')
                  FROM aclexplode(p.proacl) a) AS grants
            FROM pg_catalog.pg_proc p WHERE p.oid = ${found.routine.oid}
         `, { schema });
      const sql = this._ddl.alterRoutine({ kind, routine, original: found.routine, change, details });
      return await this._saveRoutine(kind, { schema, name }, () => this.raw(sql, { schema, split: false }), found.routine.oid);
   }

   async dropRoutine (params: { schema: string; routine: string; overload?: string }) {
      return await this._dropRoutine('p', params.schema, params.routine, params.overload);
   }

   async alterRoutine ({ routine }: {routine: antares.AlterRoutineParams}) {
      return await this._alterRoutine('p', routine);
   }

   async createRoutine (routine: antares.CreateRoutineParams) {
      if (routine.schema !== 'public')
         await this.use(routine.schema);
      return await this._saveRoutine('p', routine, () => this.raw(this._ddl.createRoutine(routine), { split: false }));
   }

   async getFunctionInformations ({ schema, func, overload }: { schema: string; func: string; overload?: string }) {
      return await this._routineInformations('f', schema, func, overload);
   }

   async dropFunction (params: { schema: string; func: string; overload?: string }) {
      return await this._dropRoutine('f', params.schema, params.func, params.overload);
   }

   /**
    * ALTER FUNCTION
    *
    * @returns {Array.<Object>} parameters
    * @memberof PostgreSQLClient
    */
   async alterFunction ({ func }: { func: antares.AlterFunctionParams }) {
      return await this._alterRoutine('f', func);
   }

   async createFunction (func: antares.CreateFunctionParams) {
      if (func.schema !== 'public')
         await this.use(func.schema);
      return await this._saveRoutine('f', func, () => this.raw(this._ddl.createFunction(func), { split: false }));
   }

   async alterTriggerFunction ({ func }: { func: antares.AlterFunctionParams}) {
      return await this._alterRoutine('f', func);
   }

   async createTriggerFunction (func: antares.CreateFunctionParams) {
      if (func.schema !== 'public')
         await this.use(func.schema);
      return await this._saveRoutine('f', func, () => this.raw(this._ddl.createTriggerFunction(func), { split: false }));
   }

   async getVariables () {
      const { rows } = await this.raw<antares.QueryResult<PgSettingRow>>(
         'SELECT name, setting, unit, category, short_desc, source, boot_val, context FROM pg_catalog.pg_settings ORDER BY name'
      );
      return mapPgSettings(rows);
   }

   async getDefaultCollation (): Promise<string | null> {
      return null;
   }

   async getEngines () {
      return {
         name: 'PostgreSQL',
         support: 'YES',
         comment: '',
         isDefault: true
      };
   }

   /**
    * EXPLAIN (FORMAT JSON) on the connection of the tab. In a transaction of the tab an error would abort it:
    * a savepoint keeps it usable. Only the first statement would be explained, the others would run: the server refuses them.
    */
   async explainQuery ({ query, schema, tabUid, autocommit, analyze }: ExplainParams): Promise<QueryPlan> {
      const args = { schema, tabUid, autocommit, split: false, singleStatement: true };
      // Without the schema: raw sets it first, and SET fails in an aborted transaction before the rollback
      const savepointArgs = { tabUid, autocommit, split: false };
      const inTransaction = !!tabUid && autocommit === false;
      const statement = query.trim().replace(/;\s*$/, '');

      if (inTransaction) await this.raw('SAVEPOINT antares_explain', savepointArgs);
      try {
         const { rows } = await this.raw(`EXPLAIN (${analyze ? 'ANALYZE, ' : ''}FORMAT JSON) ${statement}`, args);
         if (inTransaction) await this.raw('RELEASE SAVEPOINT antares_explain', savepointArgs);
         return parsePostgreSQLPlan(Object.values(rows[0])[0]);
      }
      catch (err) {
         if (inTransaction) await this.raw('ROLLBACK TO SAVEPOINT antares_explain', savepointArgs).catch((): null => null);
         throw err;
      }
   }

   async getVersion () {
      // server_version_num is reliable, version() can be customized (forks, beta builds)
      const sql = 'SELECT version(), current_setting(\'server_version_num\') AS num';
      const { rows } = await this.raw(sql);
      const infos = rows[0].version.split(',');

      return {
         number: pgVersionFromNum(rows[0].num) || infos[0].split(' ')[1],
         name: infos[0].split(' ')[0],
         arch: infos[1],
         os: infos[2]
      };
   }

   async getProcesses () {
      const sql = 'SELECT "pid", "usename", "client_addr", "datname", application_name , EXTRACT(EPOCH FROM CURRENT_TIMESTAMP - "query_start")::INTEGER, "state", "query" FROM "pg_stat_activity"';

      const { rows } = await this.raw(sql);

      return rows.map(row => {
         return {
            id: row.pid,
            user: row.usename,
            host: row.client_addr,
            database: row.datname,
            application: row.application_name,
            time: row.date_part,
            state: row.state,
            info: row.query
         };
      });
   }

   async killProcess (id: number) {
      return await this.raw(this._ddl.killProcess(id));
   }

   async killTabQuery (tabUid: string) {
      await this._connections.cancelTab(tabUid, id => {
         const sql = `SELECT pg_cancel_backend(${id})`;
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
    * Rows of a statement up to `maxRows`, read through a cursor: the rows beyond are never sent by the server.
    * Breaking the loop destroys the stream, which closes the cursor
    */
   private async _readRows (connection: pg.Client | pg.PoolClient, text: string, nest: boolean, maxRows: number) {
      const stream = connection.query(new QueryStream(text, [], {
         rowMode: nest ? 'array' : undefined,
         batchSize: Math.min(maxRows + 1, 1000)
      }));
      const rows: unknown[] = [];
      let truncated = false;

      for await (const row of stream) {
         if (rows.length === maxRows) {
            truncated = true;
            break;
         }
         rows.push(row);
      }

      return { rows, fields: (stream._result?.fields ?? []) as pg.FieldDef[], truncated };
   }

   async raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      const { scripts } = this._connections;
      const params = { autocommit: true, ...args };
      const { tabUid } = params;
      const starts = params.autocommit && !!tabUid && startsTransaction(params.split === false ? [sql] : this._querySplitter(sql, 'pg'), 'pg');
      return scripts.run(tabUid, starts, () => this._raw<T>(sql, args), {
         isOpen: () => this._connections.isInTransaction(tabUid),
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
         sql = removeOuterComments(sql, 'pg');

      const resultsArr: antares.QueryResult[] = [];
      let paramsArr = [];
      const queries = args.split
         ? this._querySplitter(sql, 'pg')
         : [sql];

      const lease = await this._connections.acquire(args, queries.find(query => query));
      const connection = lease.connection;

      try {
         if (args.schema)
            await this.use(args.schema, connection);

         // Statements of the script, to tell where it stopped if one fails
         const statementCount = queries.filter(statement => statement).length;
         let statementIndex = 0;

         for (const query of queries) {
            if (!query) continue;
            statementIndex++;
            if (statementIndex > 1) await this._connections.begin(connection, args, query);

            const timeStart = new Date();
            let timeStop: Date;
            let keysArr: antares.QueryForeign[] = [];
            let truncated = false;

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { rows, report, fields, keys, duration }: any = await new Promise((resolve, reject) => {
               (async () => {
                  try {
                     // eslint-disable-next-line @typescript-eslint/no-explicit-any
                     let res: { rows: any[]; fields: pg.FieldDef[] };
                     if (args.maxRows && READS_ROWS.test(query)) {
                        const limited = await this._readRows(connection, query, args.nest, args.maxRows);
                        res = limited;
                        truncated = limited.truncated;
                     }
                     else
                        res = await connection.query({ rowMode: args.nest ? 'array' : null, text: query, ...(args.singleStatement ? { queryMode: 'extended' } : {}) });

                     timeStop = new Date();

                     // eslint-disable-next-line @typescript-eslint/no-explicit-any
                     let ast: any;
                     const { rows, fields } = res;

                     // It only tells where the columns come from, and it's slow: an INSERT of many rows would take longer here than in the server
                     if (fields?.length) {
                        try {
                           [ast] = pgAst.parse(query);// TODO: maybe refactor
                        }
                        catch (err) {}
                     }

                     let queryResult;
                     let tablesInfo: { table: string; schema: string }[];
                     let aliases: string[] = [];

                     if (args.nest) {
                        const tablesID = [...new Set(fields.map(field => field.tableID))].toString();
                        tablesInfo = await this.getTableByIDs(tablesID);

                        const prefixes = fields.map(field => tablesInfo[field.tableID] ? `${tablesInfo[field.tableID].table}.` : '');
                        aliases = uniqueColumnNames(fields.map(field => field.name), prefixes);
                        queryResult = arrayRowsToObjects(rows, aliases.map((alias, i) => `${prefixes[i]}${alias}`));
                     }
                     else
                        queryResult = rows;

                     let remappedFields = fields
                        ? fields.map((field, i) => {
                           if (!field || Array.isArray(field))
                              return undefined;

                           let schema: string = ast && ast.from && 'schema' in ast.from[0] ? ast.from[0].schema : this._schema;
                           let table: string = ast && ast.from ? ast.from[0].name : null;

                           if (args.nest) {
                              schema = tablesInfo[field.tableID] ? tablesInfo[field.tableID].schema : this._schema;
                              table = tablesInfo[field.tableID] ? tablesInfo[field.tableID].table : null;
                           }

                           return {
                              ...field,
                              name: field.name,
                              alias: aliases[i] ?? field.name,
                              schema,
                              table,
                              // TODO: pick ast.from index if multiple
                              tableAlias: ast && ast.from ? ast.from[0].as : null,
                              orgTable: ast && ast.from ? ast.from[0].name : null,
                              type: this.types[field.dataTypeID] || field.format,
                              length: undefined as number,
                              key: undefined as string,
                              orgName: undefined as string
                           };
                        }).filter(Boolean)
                        : [];

                     if (args.details) {
                        if (remappedFields.length) {
                           paramsArr = remappedFields.map(field => {
                              return {
                                 table: field.table,
                                 schema: field.schema
                              };
                           }).filter((val, i, arr) => arr.findIndex(el => el.schema === val.schema && el.table === val.table) === i);

                           for (const paramObj of paramsArr) {
                              if (!paramObj.table || !paramObj.schema) continue;

                              try { // Column details
                                 const columns = await this.getTableColumns(paramObj, false);
                                 const indexes = await this.getTableIndexes(paramObj);
                                 const foreigns = await this.getKeyUsage(paramObj);
                                 keysArr = keysArr ? [...keysArr, ...foreigns] : foreigns;

                                 remappedFields = remappedFields.map(field => {
                                    const detailedField = columns.find(f => f.name === field.name);
                                    if (field.table === paramObj.table && field.schema === paramObj.schema) {
                                       if (detailedField) {
                                          const length = detailedField.numPrecision || detailedField.charLength || detailedField.datePrecision || null;
                                          field = { ...field, ...detailedField, length };
                                       }
                                       // The name in the result can be the one of another column: SELECT manager_id AS id
                                       const orgName = columns.find(column => column.order === field.columnID)?.name;
                                       field = { ...field, orgName, ...columnKeys(orgName, indexes, foreigns) };
                                    }

                                    return field;
                                 });
                              }
                              catch (err) {
                                 reject(err);
                              }
                           }
                        }
                     }

                     resolve({
                        duration: timeStop.getTime() - timeStart.getTime(),
                        rows: Array.isArray(queryResult) ? queryResult.some(el => Array.isArray(el)) ? [] : queryResult : false,
                        report: !Array.isArray(queryResult) ? queryResult : false,
                        fields: remappedFields,
                        keys: keysArr
                     });
                  }
                  catch (err) {
                     reject(err);
                  }
               })();
            }).catch(failedStatement(query, statementIndex, statementCount, resultsArr, { client: 'pg', hints: pgErrorHints }));

            resultsArr.push({ rows, report, fields, keys, duration, ...(truncated ? { truncated } : {}) });
         }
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

      try {
         if (args.schema) await this.use(args.schema, lease.connection);
         const stream = lease.connection.query(new QueryStream(query, [], { rowMode: 'array', batchSize: STREAM_BATCH_SIZE, highWaterMark: STREAM_BATCH_SIZE }));
         // Known once the first rows (or the end) arrive
         const fields = () => ((stream._result?.fields ?? []) as pg.FieldDef[])
            .map(field => ({ name: field.name, type: this.types[field.dataTypeID] || field.format }));
         let isRead = false;

         try {
            let hasRows = false;
            for await (const rows of batchRows<unknown[]>(whileConnected(lease.connection as pg.Client, () => stream))) {
               hasRows = true;
               yield { fields: fields(), rows };
            }
            isRead = true;
            if (!hasRows) yield { fields: fields(), rows: [] };
         }
         finally {
            // Closes the cursor of a result not read to the end
            if (!isRead) stream.destroy();
         }
      }
      finally {
         lease.release();
      }
   }
}
