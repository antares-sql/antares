import type { DuckDBConnection, DuckDBMaterializedResult, DuckDBResult, DuckDBType, DuckDBValue } from '@duckdb/node-api';
import * as antares from 'common/interfaces/antares';
import { AttachDatabaseParams, AttachedDatabase } from 'common/interfaces/attachedDatabases';
import { DataFileParams, DataFilePreview, TableFromFileParams } from 'common/interfaces/dataFiles';
import { DataSummary } from 'common/interfaces/dataSummary';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { LoadExtensionParams, SavedExtension, ServerExtension } from 'common/interfaces/extensions';
import { parseDuckDBPlan } from 'common/libs/explain/duckdb';
import { removeComments, removeOuterComments } from 'common/libs/sqlUtils';
import { uidGen } from 'common/libs/uidGen';
import { existsSync } from 'fs';

import { STREAM_BATCH_SIZE } from '../db/core/batchRows';
import { AttachDatabasesCapability, CancelQueriesCapability, DatabaseClient, DataFilesCapability, DataSummaryCapability, DbConfigCapability, ExplainCapability, ExtensionsCapability, FunctionsCapability, IdentitySyncCapability, ParquetExportCapability, RowsBatch, SchemaIdentityCapability, SchemasCapability, SequencesCapability, StreamRowsCapability, TableCheckCapability, TableDdlCapability, TableRef } from '../db/core/contracts';
import { errorMessage } from '../db/core/errorLocation';
import { arrayRowsToObjects, uniqueColumnNames } from '../db/core/resultRows';
import { failedStatement } from '../db/core/scriptError';
import { endsTransaction, startsTransaction, withRollbackNote } from '../db/core/scriptTransactions';
import { attachedSchemaNames, attachFile, attachServer, checkAttachedName, isServerType, isSystemSchema, isSystemTable, serverCount, serverQuery } from '../db/engines/duckdb/DuckDBAttached';
import { DuckDBConnections, DuckDBParams } from '../db/engines/duckdb/DuckDBConnections';
import { dataFileSource } from '../db/engines/duckdb/DuckDBDataFiles';
import { CopyByLevel, CurrentTable, DuckDBDdl, SequenceUser, TableDefinition } from '../db/engines/duckdb/DuckDBDdl';
import { DuckDBDialect, SchemaRef } from '../db/engines/duckdb/DuckDBDialect';
import { DuckDBFileInspector } from '../db/engines/duckdb/DuckDBFileInspector';
import { parquetTypes } from '../db/engines/duckdb/DuckDBParquet';
import { duckdbErrorHints, isTableMacro, MacroParam, macroSql, mapDuckDBSettings, outsideRead, parseCollations, parseColumnType, parseGeneratedExpression, parseIndexExpression, parseMacroDefaults, parseOrigin, parseTriggerBody, parseViewSelect, replaceSequences, resolveColumns, SettingRow, summaryQuery, uniqueConstraintNames, unwrapParentheses, usesSequence, withoutCascadeHint } from '../db/engines/duckdb/DuckDBParsers';
import { convertValue, hasTime, resultType } from '../db/engines/duckdb/DuckDBValues';
import { fileIdentity } from '../misc/fileIdentity';
import { BaseClient } from './BaseClient';

/** ResultReturnType of the driver (not imported: see TypeId) */
const CHANGED_ROWS = 1;
const QUERY_RESULT = 3;

/** Errors of ALTER TABLE statements DuckDB can't run on a table: it can still be rebuilt */
const UNSUPPORTED_ALTER = /^(?:Error: )?(?:Dependency|Catalog|Binder|Parser|Not implemented) Error/i;

type ResultField = Omit<antares.TableField, 'key'> & { key?: string };

/* eslint-disable camelcase */
interface ConstraintRow {
   constraint_name: string;
   constraint_type: string;
   expression: string | null;
   columns: string[];
   referenced_table: string | null;
   referenced_columns: string[];
   sql: string;
}
/* eslint-enable camelcase */

/** A macro, with the definitions of all its overloads */
export interface Macro {
   name: string;
   isTable: boolean;
   comment: string;
   /** What follows the name in its CREATE MACRO */
   sql: string;
   overloads: MacroParam[][];
}

/** A scalar and a table macro can have the same name: in the structure the second one has this suffix */
const TABLE_MACRO_SUFFIX = ' (table)';

export class DuckDBClient extends BaseClient implements DatabaseClient, SchemasCapability, DbConfigCapability, CancelQueriesCapability, TableCheckCapability, TableDdlCapability, FunctionsCapability, SequencesCapability, DataFilesCapability, ParquetExportCapability, DataSummaryCapability, AttachDatabasesCapability, ExtensionsCapability, StreamRowsCapability, IdentitySyncCapability, ExplainCapability, SchemaIdentityCapability {
   protected readonly _dialect = new DuckDBDialect();
   protected readonly _ddl = new DuckDBDdl(this._dialect);
   private readonly _connections: DuckDBConnections;
   private _transactions = 0;
   /** Databases attached when the structure was read */
   private _attached: AttachedDatabase[] = [];
   _params: DuckDBParams;

   constructor (args: antares.ClientParams) {
      super(args);
      // Connecting again (e.g. after a reload of the window) finds the same database in memory
      this._params = { ...this._params, memoryId: this._params.memoryId ?? args.uid ?? uidGen() };
      this._connections = new DuckDBConnections(this._params, this._dialect);
   }

   get dialect () {
      return this._dialect;
   }

   get ddl () {
      return this._ddl;
   }

   /** Name of the connected database */
   get catalog () {
      return this._dialect.catalog ?? '';
   }

   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   /** Objects of a schema in the duckdb_*() catalog functions, which list every attached database */
   private _inSchema (name: string) {
      const { catalog, schema } = this._dialect.schemaRef(name);
      return `database_name = ${this._str(catalog)} AND schema_name = ${this._str(schema)}`;
   }

   /**
    * Reads the catalog functions. They go through every attached database, so one that can't be reached anymore would
    * make the connected one unusable too: it's detached.
    */
   async catalogRows<T> (sql: string): Promise<T[]> {
      const hasAttached = this._attached.length > 0;
      const run = async () => (await this.raw<antares.QueryResult<T>>(sql)).rows;
      const read = () => sql.includes('duckdb_triggers()') ? this._connections.readTriggers(run) : run();
      try {
         return await read();
      }
      catch (err) {
         if (!hasAttached) throw err;
         await this._detachUnreachable();
         return await read();
      }
   }

   private _inTable ({ schema, table }: TableRef) {
      return `${this._inSchema(schema)} AND table_name = ${this._str(table)}`;
   }

   getTypeInfo (type: string): antares.TypeInformations {
      return this._ddl.getTypeInfo(type);
   }

   connect () {
      return this._connections.connect();
   }

   /** A new connection on the database (exporter and importer): close it when done */
   getConnection (schema?: string): Promise<DuckDBConnection> {
      return this._connections.open(schema);
   }

   async getDbConfig () {
      const { databasePath, readonly, memoryId } = this._params;
      return { databasePath, readonly, memoryId };
   }

   async getSchemaIdentity ({ schema }: { schema: string }) {
      const { databasePath, memoryId } = this._params;
      return JSON.stringify([databasePath && databasePath !== ':memory:' ? fileIdentity(databasePath) : memoryId, schema.toLowerCase()]);
   }

   ping () {
      return this.raw('SELECT 1');
   }

   destroy () {
      return this._connections.destroy();
   }

   /** Queries of the app are schema-qualified, the ones of the tabs get their schema with each run */
   use (): void {
      return null;
   }

   // Extensions

   async getExtensions (): Promise<ServerExtension[]> {
      const { rows } = await this.raw<antares.QueryResult<Omit<ServerExtension, 'aliases'> & { aliases: string }>>(`
         SELECT extension_name AS name, description, to_json(aliases)::VARCHAR AS aliases, loaded AS "isLoaded", installed AS "isInstalled",
            install_mode = 'STATICALLY_LINKED' AS "isBuiltIn", installed_from = 'community' AS "isCommunity"
         FROM duckdb_extensions() ORDER BY name
      `);
      return rows.map(row => ({
         ...row,
         description: row.description ?? '',
         aliases: JSON.parse(row.aliases ?? '[]'),
         isCommunity: !!row.isCommunity
      }));
   }

   /** It's loaded in the database, so for every connection to it: DuckDB can't unload it */
   async loadExtension ({ name, isCommunity, canDownload }: LoadExtensionParams): Promise<SavedExtension> {
      const wanted = name.trim().toLowerCase();
      if (!/^\w+$/.test(wanted)) throw new Error(`"${name}" is not the name of an extension`); // A path would load any file

      // DuckDB lists all of its own ones, and the others only once downloaded
      const known = (await this.getExtensions()).find(extension => extension.name === wanted || extension.aliases.includes(wanted));
      const extension: SavedExtension = { name: known?.name ?? wanted, ...((known?.isCommunity ?? isCommunity) ? { isCommunity: true } : {}) };

      if (!known?.isInstalled) {
         if (!canDownload) throw new Error('Download it again from the Extensions window');
         await this.raw(`INSTALL ${extension.name}${extension.isCommunity ? ' FROM community' : ''}`, { split: false });
      }
      if (!known?.isLoaded) await this.raw(`LOAD ${extension.name}`, { split: false });
      return extension;
   }

   // Attached databases

   async getAttachedDatabases (): Promise<AttachedDatabase[]> {
      const { rows } = await this.raw<antares.QueryResult<{ name: string; type: string; path: string | null }>>(
         `SELECT database_name AS name, type, path FROM duckdb_databases() WHERE NOT internal AND database_name <> ${this._str(this.catalog)} ORDER BY name`
      );
      return rows.map(({ name, type, path }) => ({ name, type, ...(path && !isServerType(type) ? { file: path } : {}) }));
   }

   async attachDatabase ({ name, file, connection }: AttachDatabaseParams) {
      const { rows } = await this.raw<antares.QueryResult<{ name: string }>>(
         `SELECT schema_name AS name FROM duckdb_schemas() WHERE database_name = ${this._str(this.catalog)}`
      );
      const attached = await this.getAttachedDatabases();
      checkAttachedName(name, [this.catalog, ...rows.map(row => row.name), ...attached.map(database => database.name)]);

      if (file) {
         // DuckDB attaches a missing SQLite file without errors, then every query on the structure fails
         if (!existsSync(file)) throw new Error(`Cannot open database "${file}": the file does not exist`);
         this._connections.checkAttachable(file);
         await this.raw(attachFile(this._dialect, name, file), { split: false }).catch(err => {
            // What DuckDB answers to the types of files it would read as data (e.g. JSON)
            throw /in-memory database in read-only/i.test(String(err)) ? new Error(`"${file}" is not a database`) : err;
         });
         this._connections.fileAttached(name, file);
      }
      else {
         const { createSecret, attach, dropSecret } = attachServer(this._dialect, name, connection);
         try {
            await this.raw(createSecret, { split: false, logContent: createSecret.replace(/ \(TYPE.*/s, ' (...)') });
            await this.raw(attach, { split: false });
         }
         finally {
            await this.raw(dropSecret, { split: false });
         }
      }

      try { // Not every database that can be attached can be read
         await this.raw(`SELECT COUNT(*) FROM duckdb_columns() WHERE database_name = ${this._str(name)}`);
      }
      catch (err) {
         await this.detachDatabase({ name });
         throw err;
      }
   }

   async detachDatabase ({ name }: { name: string }) {
      // From the connected database: the current one of a connection can't be detached by itself
      await this.raw(`DETACH DATABASE IF EXISTS ${this._dialect.quoteIdentifier(name)}`, { split: false, schema: 'main' });
   }

   private async _detachUnreachable () {
      for (const { name, type, file } of await this.getAttachedDatabases()) {
         const isReachable = isServerType(type)
            ? await this.raw(serverQuery(this._dialect, type, name, 'SELECT 1')).then(() => true, () => false)
            : !file || existsSync(file);
         if (!isReachable) await this.detachDatabase({ name });
      }
   }

   /** DuckDB reads the structure of a server once, until asked to do it again */
   private async _refreshAttached () {
      for (const type of new Set(this._attached.map(database => database.type).filter(isServerType)))
         await this.raw(`CALL ${type}_clear_cache()`, { split: false });
   }

   // Structure

   async getStructure (schemas: Set<string>) {
      /* eslint-disable camelcase */
      interface SchemaRow {
         database_name: string;
         schema_name: string;
      }

      interface TableRow extends SchemaRow {
         name: string;
         type: string;
         comment: string | null;
         estimated_size: number | null;
      }

      interface TriggerRow extends SchemaRow {
         trigger_name: string;
         table_name: string;
      }

      interface MacroRow extends SchemaRow {
         name: string;
         is_table: boolean;
      }
      /* eslint-enable camelcase */

      this._attached = await this.getAttachedDatabases();
      if (!schemas.size || [...schemas].some(schema => this._dialect.attachedSchemas.has(schema)))
         await this._refreshAttached();

      const allSchemas = await this.catalogRows<SchemaRow>('SELECT database_name, schema_name FROM duckdb_schemas() ORDER BY database_name, schema_name');
      const local = allSchemas.filter(row => row.database_name === this.catalog).map(row => row.schema_name);
      const typeOf = (catalog: string) => this._attached.find(({ name }) => name === catalog)?.type;
      this._dialect.attachedSchemas = attachedSchemaNames(allSchemas
         .filter(row => typeOf(row.database_name) && !isSystemSchema(typeOf(row.database_name), row.schema_name))
         .map(row => ({ catalog: row.database_name, schema: row.schema_name })), local);

      let tables: TableRow[] = [];
      let triggers: TriggerRow[] = [];
      let macros: MacroRow[] = [];
      let sequences: (SchemaRow & { name: string })[] = [];

      if (schemas.size) {
         const filter = `(${[...schemas].map(schema => `(${this._inSchema(schema)})`).join(' OR ')})`;
         tables = await this.catalogRows<TableRow>(`
            SELECT database_name, schema_name, table_name AS name, 'table' AS type, comment, estimated_size FROM duckdb_tables() WHERE ${filter} AND NOT internal
            UNION ALL
            SELECT database_name, schema_name, view_name, 'view', comment, NULL FROM duckdb_views() WHERE ${filter} AND NOT internal
            ORDER BY name
         `);
         triggers = await this.catalogRows<TriggerRow>(
            `SELECT database_name, schema_name, trigger_name, table_name FROM duckdb_triggers() WHERE ${filter} ORDER BY table_name, trigger_name`
         );
         macros = await this.catalogRows<MacroRow>(`
            SELECT DISTINCT database_name, schema_name, function_name AS name, function_type = 'table_macro' AS is_table
            FROM duckdb_functions() WHERE ${filter} AND NOT internal AND function_type IN ('macro', 'table_macro') ORDER BY name, is_table
         `);
         sequences = await this.catalogRows<SchemaRow & { name: string }>(
            `SELECT database_name, schema_name, sequence_name AS name FROM duckdb_sequences() WHERE ${filter} ORDER BY name`
         );
      }

      const isIn = ({ catalog, schema }: SchemaRef) => (row: SchemaRow) => row.database_name === catalog && row.schema_name === schema;
      const schemaElements = (name: string, ref: SchemaRef, attached?: AttachedDatabase) => ({
         name,
         ...(attached ? { attached } : {}),
         size: 0,
         tables: tables.filter(isIn(ref)).filter(table => !isSystemTable(attached?.type, table.name)).map(table => ({
            name: table.name,
            type: table.type,
            // DuckDB doesn't know how many they are in the other engines
            rows: table.type === 'table' && (!attached || attached.type === 'duckdb') ? Number(table.estimated_size) : false as const,
            size: false,
            comment: table.comment ?? '',
            collation: '',
            engine: ''
         })),
         // Nothing can be changed in an attached database, and these have nothing else to show
         functions: attached
            ? []
            : macros.filter(isIn(ref)).map((macro, i, list) => ({
               name: macro.is_table && list[i - 1]?.name === macro.name ? `${macro.name}${TABLE_MACRO_SUFFIX}` : macro.name
            })),
         procedures: [] as null[],
         sequences: attached ? [] : sequences.filter(isIn(ref)).map(({ name }) => ({ name })),
         triggers: attached
            ? []
            : triggers.filter(isIn(ref)).map(trigger => ({
               name: `${trigger.table_name}.${trigger.trigger_name}`,
               orgName: trigger.trigger_name,
               table: trigger.table_name
            })),
         schedulers: [] as null[]
      });

      return [
         ...local.map(name => schemaElements(name, { catalog: this.catalog, schema: name })),
         ...[...this._dialect.attachedSchemas].map(([name, ref]) =>
            schemaElements(name, ref, this._attached.find(database => database.name === ref.catalog)))
      ];
   }

   async getTableColumns ({ schema, table }: TableRef) {
      /* eslint-disable camelcase */
      interface ColumnRow {
         column_name: string;
         column_index: number;
         data_type: string;
         column_default: string | null;
         is_nullable: boolean;
         is_generated: boolean;
         generation_expression: string | null;
         comment: string | null;
      }
      /* eslint-enable camelcase */

      const rows = await this.catalogRows<ColumnRow>(`
         SELECT column_name, column_index, data_type, column_default, is_nullable, is_generated, generation_expression, comment
         FROM duckdb_columns() WHERE ${this._inTable({ schema, table })} ORDER BY column_index
      `);

      // The SQL of the tables of a server would be made up by DuckDB
      const isAttached = this._dialect.attachedSchemas.has(schema);
      const [definition] = !isAttached && rows.some(column => column.data_type === 'VARCHAR')
         ? await this.catalogRows<{ sql: string | null }>(`SELECT sql FROM duckdb_tables() WHERE ${this._inTable({ schema, table })}`)
         : [];
      const collations = parseCollations(definition?.sql ?? '');

      return rows.map(column => {
         const { type, precision, scale } = parseColumnType(column.data_type);
         return {
            name: column.column_name,
            key: null as null,
            type,
            schema,
            table,
            numPrecision: precision,
            numLength: precision,
            numScale: scale,
            datePrecision: null as null,
            charLength: null as null,
            nullable: column.is_nullable,
            unsigned: null as null,
            zerofill: null as null,
            order: Number(column.column_index),
            default: column.is_generated ? null : column.column_default,
            charset: null as null,
            collation: collations.get(column.column_name) ?? null,
            autoIncrement: false,
            onUpdate: null as null,
            comment: column.comment ?? '',
            ...(column.is_generated ? { generated: parseGeneratedExpression(column.generation_expression, column.data_type), generatedStorage: 'VIRTUAL' as const } : {})
         };
      });
   }

   /** Rows are counted from the metadata of the table: it's fast whatever its size */
   async getTableApproximateCount ({ schema, table }: TableRef): Promise<number> {
      const ref = this._dialect.schemaRef(schema);
      const type = this._attached.find(({ name }) => name === ref.catalog)?.type;
      const { rows } = await this.raw(isServerType(type)
         ? serverCount(this._dialect, type, ref, table)
         : `SELECT COUNT(*) AS count FROM ${this._dialect.objectRef(schema, table)}`);
      return rows.length ? Number(rows[0].count) : 0;
   }

   async getTableOptions ({ schema, table }: TableRef) {
      const rows = await this.catalogRows<{ comment: string | null }>(`SELECT comment FROM duckdb_tables() WHERE ${this._inTable({ schema, table })}`);
      return { name: table, comment: rows[0]?.comment ?? '' };
   }

   private async _getConstraints (ref: TableRef, type: string): Promise<ConstraintRow[]> {
      const rows = await this.catalogRows<Record<string, string>>(`
         SELECT constraint_name, constraint_type, expression, constraint_text AS sql, referenced_table,
            to_json(constraint_column_names)::VARCHAR AS columns, to_json(referenced_column_names)::VARCHAR AS referenced_columns
         FROM duckdb_constraints() WHERE ${this._inTable(ref)} AND constraint_type = ${this._str(type)} ORDER BY constraint_index
      `);

      const names = uniqueConstraintNames(rows.map(row => row.constraint_name));
      return rows.map((row, i) => ({
         ...row,
         // eslint-disable-next-line camelcase
         constraint_name: names[i],
         columns: JSON.parse(row.columns ?? '[]'),
         // eslint-disable-next-line camelcase
         referenced_columns: JSON.parse(row.referenced_columns ?? '[]')
      }) as unknown as ConstraintRow);
   }

   async getTableIndexes (ref: TableRef) {
      const indexes = await this.catalogRows<{ name: string; unique: boolean; expressions: string }>(`
         SELECT index_name AS name, is_unique AS unique, to_json(expressions::VARCHAR[])::VARCHAR AS expressions
         FROM duckdb_indexes() WHERE ${this._inTable(ref)} ORDER BY index_name
      `);
      const primary = await this._getConstraints(ref, 'PRIMARY KEY');
      const unique = await this._getConstraints(ref, 'UNIQUE');

      const remap = (name: string, type: string, columns: string[]) => columns.map(column => ({
         name,
         column,
         type,
         indexType: null as null,
         cardinality: null as null,
         comment: '',
         indexComment: ''
      }));

      return [
         ...primary.flatMap(constraint => remap('PRIMARY', 'PRIMARY', constraint.columns)),
         ...unique.flatMap(constraint => remap(constraint.constraint_name, 'UNIQUE', constraint.columns)),
         ...indexes.flatMap(index => remap(index.name, index.unique ? 'UNIQUE' : 'INDEX', (JSON.parse(index.expressions) as string[]).map(parseIndexExpression)))
      ];
   }

   async getTableChecks (ref: TableRef): Promise<antares.TableCheck[]> {
      const checks = await this._getConstraints(ref, 'CHECK');
      return checks.map(check => ({ name: check.constraint_name, clause: unwrapParentheses(check.expression) }));
   }

   async getKeyUsage (ref: TableRef) {
      const foreigns = await this._getConstraints(ref, 'FOREIGN KEY');

      return foreigns.flatMap(foreign => foreign.columns.map((field, i) => ({
         schema: ref.schema,
         table: ref.table,
         field,
         position: i + 1,
         constraintPosition: i + 1,
         constraintName: foreign.constraint_name,
         refSchema: ref.schema, // Foreign keys to other schemas are refused
         refTable: foreign.referenced_table,
         refField: foreign.referenced_columns[i],
         onUpdate: 'NO ACTION',
         onDelete: 'NO ACTION'
      })));
   }

   /** Everything needed to create the table again */
   async getTableDefinition (ref: TableRef): Promise<TableDefinition> {
      const indexes = new Map<string, antares.TableIndex>();
      for (const { name, type, column } of await this.getTableIndexes(ref))
         indexes.set(name, { name, type, fields: [...indexes.get(name)?.fields ?? [], column] });

      return {
         schema: ref.schema,
         name: ref.table,
         fields: await this.getTableColumns(ref) as unknown as antares.TableField[],
         indexes: [...indexes.values()],
         foreigns: await this.getKeyUsage(ref) as antares.TableForeign[],
         checks: await this.getTableChecks(ref),
         comment: (await this.getTableOptions(ref)).comment,
         uniqueConstraints: (await this._getConstraints(ref, 'UNIQUE')).map(constraint => constraint.constraint_name)
      };
   }

   async getTableDll (ref: TableRef) {
      const definition = await this.getTableDefinition(ref);
      return [this._ddl.createTableStructure(definition), ...this._ddl.createTableExtras(definition)]
         .map(statement => `${statement};`)
         .join('\n');
   }

   // Tables

   /** Runs the statements on a connection of their own, all or none */
   private async _transaction (statements: (string | CopyByLevel)[]) {
      const tabUid = `ddl-${++this._transactions}`;
      const run = (sql: string) => this.raw(sql, { split: false, tabUid, autocommit: false });
      try {
         for (const statement of statements)
            await (typeof statement === 'string' ? run(statement) : this._copyByLevel(statement, run));
         await this.commitTab(tabUid);
      }
      finally {
         await this.destroyConnectionToCommit(tabUid); // Rolls back if not committed
      }
   }

   private async _copyByLevel ({ mark, copy }: CopyByLevel, run: (sql: string) => Promise<antares.QueryResult>) {
      for (let level = 0; (await run(mark(level))).report.affectedRows; level++)
         await run(copy(level));
      await run(copy()); // Refused by DuckDB if there are any, with its error: never left out silently
   }

   async createTable (params: antares.CreateTableParams) {
      await this._transaction(this._ddl.createTable(params));
   }

   async alterTable (params: antares.AlterTableParams) {
      const ref = { schema: params.schema, table: params.table };
      const { fields, checks, comment, uniqueConstraints } = await this.getTableDefinition(ref);
      const current: CurrentTable = {
         columns: fields,
         checks,
         comment,
         uniqueConstraints,
         triggers: (await this.getTriggers(params.schema)).filter(trigger => trigger.table === params.table)
      };

      const statements = this._ddl.alterTable(params, current);
      if (statements) {
         if (!statements.length) return;
         try {
            return await this._transaction(statements);
         }
         catch (err) {
            if (!UNSUPPORTED_ALTER.test(String(err))) throw err;
         }
      }

      await this._checkRebuildable(ref);
      await this._transaction(this._ddl.rebuildTable(params, current));
   }

   /** A table referenced by the foreign keys of other tables can't be dropped, so not even rebuilt */
   private async _checkRebuildable ({ schema, table }: TableRef) {
      const rows = await this.catalogRows<{ name: string }>(`
         SELECT DISTINCT table_name AS name FROM duckdb_constraints()
         WHERE ${this._inSchema(schema)} AND constraint_type = 'FOREIGN KEY' AND referenced_table = ${this._str(table)} AND table_name <> ${this._str(table)}
         ORDER BY name
      `);
      if (rows.length)
         throw new Error(`DuckDB can't make this change to "${table}" while other tables have foreign keys to it (${rows.map(({ name }) => `"${name}"`).join(', ')}): remove those foreign keys first, then add them again`);
   }

   async duplicateTable (params: TableRef) {
      return await this.raw(this._ddl.duplicateTable(params), { split: false });
   }

   async truncateTable (params: TableRef) {
      return await this.raw(this._ddl.truncateTable(params), { split: false });
   }

   async dropTable (params: TableRef) {
      return await this.raw(this._ddl.dropTable(params), { split: false });
   }

   // Data files

   /** Reads the files on the connections of this client: they see its attached databases and extensions */
   private get _files () {
      return new DuckDBFileInspector({
         rows: async sql => (await this.raw<antares.QueryResult<Record<string, unknown>>>(sql, { split: false })).rows
      }, this._dialect);
   }

   async getDataFileQuery (params: DataFileParams) {
      const files = this._files;
      const source = await files.fileOptions(params)
         .then(options => files.fileSource(params.file, options))
         .catch(() => dataFileSource(this._dialect, params.file));
      return `SELECT * FROM ${source}`;
   }

   async previewDataFile (params: DataFileParams): Promise<DataFilePreview> {
      return await this._files.preview(params);
   }

   async createTableFromFile (params: TableFromFileParams) {
      const files = this._files;
      const options = await files.fileOptions(params);
      const source = await files.fileSource(params.file, options);
      const emptyText = options?.emptyCells === 'text'
         ? (await files.describe(source)).filter(column => column.type === 'VARCHAR').map(column => column.name)
         : [];
      try {
         return await this.raw(this._ddl.createTableFrom(params, source, emptyText), { split: false, tabUid: params.tabUid, autocommit: true });
      }
      finally {
         if (params.tabUid) await this.destroyConnectionToCommit(params.tabUid);
      }
   }

   /** DuckDB writes a temporary file first: after an error, or if cancelled, the one that was there is still whole */
   async exportParquet ({ query, file, ...args }: { query: string; file: string } & antares.QueryParams) {
      const copy = (query: string) => `COPY (\n${query}\n) TO ${this._str(file)} (FORMAT parquet)`;
      await this._checkSyntax(copy(query));
      const { report } = await this.raw(copy(await this._parquetQuery(query, args)), { ...args, split: false });
      return report.affectedRows;
   }

   /** The query with the columns Parquet would change written with a type that keeps them */
   private async _parquetQuery (query: string, args: antares.QueryParams): Promise<string> {
      const { rows: columns } = await this.raw(`DESCRIBE\n${query}`, { ...args, split: false });
      const types = columns.map(column => parquetTypes(column.column_type));
      if (types.every(([type], i) => type === columns[i].column_type)) return query;

      const source = `(\n${query}\n) AS t(${columns.map((_, i) => `c${i}`).join(', ')})`;
      // The largest integers don't fit in a DECIMAL. Looked for before: an error would abort the transaction of the tab
      const checked = types.flatMap((list, i) => list.length > 1 ? [i] : []);
      if (checked.length) {
         const fits = checked.map(i => `bool_and(TRY_CAST(c${i} AS ${types[i][0]})::VARCHAR IS NOT DISTINCT FROM c${i}::VARCHAR) AS f${i}`);
         const { rows: [row] } = await this.raw(`SELECT ${fits.join(', ')} FROM ${source}`, { ...args, split: false });
         for (const i of checked)
            if (row[`f${i}`] === false) types[i].shift();
      }

      const select = columns.map(({ column_name: name, column_type: type }, i) =>
         `${types[i][0] === type ? `c${i}` : `CAST(c${i} AS ${types[i][0]})`} AS ${this._dialect.quoteIdentifier(name)}`);
      return `SELECT ${select.join(', ')} FROM ${source}`;
   }

   async getDataSummary ({ query, ...args }: { query: string } & antares.QueryParams): Promise<DataSummary> {
      await this._checkSyntax(`SUMMARIZE\n${query}`);
      const { rows: columns } = await this.raw(`DESCRIBE\n${query}`, { ...args, split: false });
      const isDate = columns.map(column => column.column_type === 'DATE');
      const { rows } = await this.raw(summaryQuery(query, isDate), { ...args, split: false });
      const total = Number(rows[0]?.count ?? 0);

      return {
         rows: total,
         columns: rows.map((row, i) => {
            // Read as timestamps: the average of some dates has a time, their values don't
            const value = (text: string | null) => isDate[i] && text ? text.replace(/ \d{2}:\d{2}:\d{2}(\.\d+)?$/, '') : text;
            const nullPercentage = row.null_percentage === null || !total ? null : Number(row.null_percentage);
            const values = Math.round(total * (1 - (nullPercentage ?? 0) / 100));
            return {
               name: columns[i].column_name,
               type: columns[i].column_type,
               nullPercentage,
               distinct: Math.min(Number(row.approx_unique), values), // The estimate can exceed the number of values
               min: value(row.min),
               max: value(row.max),
               average: row.avg,
               deviation: row.std,
               q25: value(row.q25),
               median: value(row.q50),
               q75: value(row.q75)
            };
         })
      };
   }

   /** Plan on the connection of the tab (its temporary tables are seen), as JSON; with `analyze` the query runs */
   async explainQuery ({ query, schema, tabUid, autocommit, analyze, forAgent }: ExplainParams): Promise<QueryPlan> {
      const sql = `EXPLAIN ${analyze ? 'ANALYZE ' : ''}(FORMAT JSON) ${query.trim().replace(/;\s*$/, '')}`;
      if (forAgent) await this._checkInsideDatabase(query.trim().replace(/;\s*$/, ''));
      await this._checkSyntax(sql);
      const { rows } = await this.raw(sql, { schema, tabUid, autocommit, split: false });
      return parseDuckDBPlan(rows[0].explain_value);
   }

   /** For the AI agent: planning a query that reads files or URLs would read them (the agent must not see the computer) */
   private async _checkInsideDatabase (sql: string) {
      const lease = await this._connections.acquire();
      try {
         const [json] = (await lease.connection.runAndReadAll(`SELECT json_serialize_sql(${this._str(sql)})::VARCHAR`)).getRowsJson()[0] as string[];
         const reason = outsideRead(JSON.parse(json));
         if (reason) throw new Error(`Only queries on the tables of the database have a plan for the AI agent: ${reason}.`);
      }
      finally {
         lease.release();
      }
   }

   /** Out of the connection of the tab, where even a syntax error (not every query can be wrapped) aborts the transaction */
   private async _checkSyntax (sql: string) {
      const lease = await this._connections.acquire();
      try {
         await lease.connection.extractStatements(sql);
      }
      finally {
         lease.release();
      }
   }

   // Schemas

   async createSchema (params: { name: string }) {
      return await this.raw(this._ddl.createSchema(params), { split: false });
   }

   /** Schemas can't be renamed and have no options */
   async alterSchema (): Promise<void> {
      return null;
   }

   async dropSchema (params: { database: string }) {
      return await this.raw(this._ddl.dropSchema(params), { split: false });
   }

   // Views

   async getViewInformations ({ schema, view }: { schema: string; view: string }) {
      const rows = await this.catalogRows<{ sql: string }>(
         `SELECT sql FROM duckdb_views() WHERE ${this._inSchema(schema)} AND view_name = ${this._str(view)}`
      );
      return rows.map(row => ({ name: view, sql: parseViewSelect(row.sql, view) }))[0];
   }

   async createView (params: antares.CreateViewParams) {
      return await this.raw(this._ddl.createView(params), { split: false });
   }

   async alterView ({ view }: { view: antares.AlterViewParams }) {
      const oldName = view.oldName ?? view.name;
      const rows = await this.catalogRows<{ comment: string | null }>(
         `SELECT comment FROM duckdb_views() WHERE ${this._inSchema(view.schema)} AND view_name = ${this._str(oldName)}`
      );

      await this._transaction([
         this._ddl.dropView({ schema: view.schema, view: oldName }),
         this._ddl.createView(view),
         ...(rows[0]?.comment ? [this._ddl.commentView(view.schema, view.name, rows[0].comment)] : [])
      ]);
   }

   async dropView (params: { schema: string; view: string }) {
      return await this.raw(this._ddl.dropView(params), { split: false });
   }

   // Triggers

   /** Triggers of a schema, with `UPDATE OF columns` in their event */
   async getTriggers (schema: string) {
      const rows = await this.catalogRows<{ name: string; table: string; activation: string; event: string; columns: string; sql: string }>(`
         SELECT trigger_name AS name, table_name AS table, action_timing AS activation, event_manipulation AS event, to_json(columns)::VARCHAR AS columns, sql
         FROM duckdb_triggers() WHERE ${this._inSchema(schema)} ORDER BY trigger_oid
      `);

      return rows.map(row => {
         const columns = JSON.parse(row.columns ?? '[]') as string[];
         return {
            name: row.name,
            table: row.table,
            activation: row.activation,
            event: this._ddl.triggerEvent(row.event, columns),
            columns,
            sql: parseTriggerBody(row.sql)
         };
      });
   }

   /** The structure names the triggers `table.trigger` */
   private async _findTrigger (schema: string, trigger: string) {
      return (await this.getTriggers(schema)).find(({ table, name }) => `${table}.${name}` === trigger);
   }

   async getTriggerInformations ({ schema, trigger }: { schema: string; trigger: string }) {
      const info = await this._findTrigger(schema, trigger);
      return info && {
         name: info.name,
         table: info.table,
         activation: info.activation,
         event: info.event.split(' ')[0],
         sql: info.sql
      };
   }

   async createTrigger (params: antares.CreateTriggerParams) {
      return await this.raw(this._ddl.createTrigger(params), { split: false });
   }

   async alterTrigger ({ trigger }: { trigger: antares.AlterTriggerParams }) {
      const { schema, oldName } = trigger;
      const triggers = await this.getTriggers(schema);
      // The table can be changed too: the old one is known only by the name of the trigger
      const original = triggers.find(({ table, name }) => name === oldName && table === trigger.table) ?? triggers.find(({ name }) => name === oldName);
      if (!original) throw new Error(`Trigger "${oldName}" not found`);

      await this._transaction([
         this._ddl.dropTrigger({ schema, table: original.table, name: original.name }),
         this._ddl.createTrigger({
            ...trigger,
            event: original.table === trigger.table ? this._ddl.triggerEvent(String(trigger.event), original.columns) : trigger.event
         })
      ]);
   }

   async dropTrigger ({ schema, trigger }: { schema: string; trigger: string }) {
      const info = await this._findTrigger(schema, trigger);
      if (!info) throw new Error(`Trigger "${trigger}" not found`);
      return await this.raw(this._ddl.dropTrigger({ schema, table: info.table, name: info.name }), { split: false });
   }

   // Macros

   /** Macros of a schema in creation order, or the ones with a name */
   async getMacros (schema: string, name?: string): Promise<Macro[]> {
      const rows = await this.catalogRows<{ name: string; isTable: boolean; comment: string | null; parameters: string; types: string; body: string }>(`
         SELECT function_name AS name, function_type = 'table_macro' AS "isTable", comment, macro_definition AS body,
            to_json(parameters)::VARCHAR AS parameters, to_json(parameter_types)::VARCHAR AS types
         FROM duckdb_functions() WHERE ${this._inSchema(schema)} AND NOT internal AND function_type IN ('macro', 'table_macro')
            ${name === undefined ? '' : `AND function_name = ${this._str(name)}`}
         ORDER BY function_oid
      `);
      if (!rows.length) return [];

      const params = [...new Set(rows.flatMap(({ parameters }) => (JSON.parse(parameters ?? '[]') as string[])).map(param => param.toLowerCase()))];
      const keywords = params.length
         ? await this.catalogRows<{ word: string }>(
            `SELECT keyword_name AS word FROM duckdb_keywords() WHERE keyword_category <> 'unreserved' AND keyword_name IN (${params.map(param => this._str(param)).join(', ')})`
         )
         : [];
      const reserved = new Set(keywords.map(({ word }) => word));
      const quoteName = (param: string) => /^[a-z_]\w*$/i.test(param) && !reserved.has(param.toLowerCase()) ? param : this._dialect.quoteIdentifier(param);

      const groups = new Map<string, typeof rows>();
      for (const row of rows) {
         const key = `${row.isTable} ${row.name}`;
         groups.set(key, [...groups.get(key) ?? [], row]);
      }

      const macros: Macro[] = [];
      for (const definitions of groups.values()) {
         const [{ name, isTable, comment }] = definitions;
         const overloads = await this._macroParameters({ schema, name, isTable }, definitions.map(({ parameters, types }) => {
            const paramTypes = JSON.parse(types ?? '[]') as (string | null)[];
            return (JSON.parse(parameters ?? '[]') as string[]).map((param, i) => ({ name: param, type: paramTypes[i] ?? null }));
         }));
         const sql = macroSql(definitions.map(({ body }, i) => ({ parameters: overloads[i], body })), isTable, quoteName);
         macros.push({ name, isTable, comment: comment ?? '', overloads, sql });
      }
      return macros;
   }

   /** The parameters with their default values: without them, saving the macro would remove the defaults */
   private async _macroParameters ({ schema, name, isTable }: { schema: string; name: string; isTable: boolean }, overloads: MacroParam[][]) {
      if (overloads.every(parameters => !parameters.length)) return overloads;

      // Out of the connections of the tabs: an error aborts their transaction
      const lease = await this._connections.acquire();
      try {
         await lease.connection.run(`SELECT ${isTable ? '* FROM ' : ''}${this._dialect.objectRef(schema, name)}(__antares_unknown := 0)`);
      }
      catch (err) {
         const parsed = parseMacroDefaults(errorMessage(err), name, overloads);
         if (parsed) return parsed;
      }
      finally {
         lease.release();
      }
      throw new Error(`Can't read the parameters of the macro "${name}"`);
   }

   /** The macro of an element of the structure */
   private async _findMacro (schema: string, element: string): Promise<Macro> {
      const macro = (await this.getMacros(schema, element)).sort((a, b) => Number(a.isTable) - Number(b.isTable))[0] ??
         (element.endsWith(TABLE_MACRO_SUFFIX)
            ? (await this.getMacros(schema, element.slice(0, -TABLE_MACRO_SUFFIX.length))).find(({ isTable }) => isTable)
            : undefined);
      if (!macro) throw new Error(`Macro "${element}" not found`);
      return macro;
   }

   async getFunctionInformations ({ schema, func }: { schema: string; func: string }) {
      const { name, isTable, comment, sql, overloads } = await this._findMacro(schema, func);
      const longest = overloads.reduce((a, b) => b.length > a.length ? b : a);
      return {
         name,
         comment,
         sql,
         returns: isTable ? 'TABLE' : '',
         parameters: longest.map(param => ({ ...param, length: '', context: 'IN' }))
      };
   }

   private _createMacro ({ schema, name, sql, comment }: Pick<antares.CreateFunctionParams, 'schema' | 'name' | 'sql' | 'comment'>) {
      return [
         this._ddl.createMacro({ schema, name, sql }),
         ...(comment ? [this._ddl.commentMacro({ schema, name, isTable: isTableMacro(sql), comment })] : [])
      ];
   }

   async createFunction (params: antares.CreateFunctionParams) {
      await this._transaction(this._createMacro(params));
   }

   /** Macros can't be altered, nor renamed */
   async alterFunction ({ func }: { func: antares.AlterFunctionParams }) {
      const { schema } = func;
      const old = { schema, name: func.oldName ?? func.name, isTable: func.returns === 'TABLE' };
      await this._transaction([this._ddl.dropMacro(old), ...this._createMacro(func)]).catch(err => {
         throw withoutCascadeHint(err);
      });
   }

   async dropFunction ({ schema, func }: { schema: string; func: string }) {
      const { name, isTable } = await this._findMacro(schema, func);
      await this.raw(this._ddl.dropMacro({ schema, name, isTable }), { split: false }).catch(err => {
         throw withoutCascadeHint(err);
      });
   }

   // Sequences

   /** Columns of any schema with a default that uses the sequence */
   private async _getSequenceUsers (schema: string, sequence: string): Promise<SequenceUser[]> {
      const rows = await this.catalogRows<SequenceUser>(`
         SELECT schema_name AS schema, table_name AS table, column_name AS name, column_default AS default
         FROM duckdb_columns() WHERE database_name = ${this._str(this.catalog)} AND NOT internal AND NOT is_generated AND column_default ILIKE '%nextval(%'
         ORDER BY schema_name, table_name, column_index
      `);
      return rows.filter(row => usesSequence(row.default, { catalog: this.catalog, schema, name: sequence }, row.schema));
   }

   async getSequenceInformations ({ schema, sequence }: { schema: string; sequence: string }): Promise<antares.SequenceDetails> {
      const [row] = await this.catalogRows<{ increment: string; min: string; max: string; cycle: boolean; comment: string | null; sql: string }>(`
         SELECT increment_by::VARCHAR AS increment, min_value::VARCHAR AS min, max_value::VARCHAR AS max, cycle, comment, sql
         FROM duckdb_sequences() WHERE ${this._inSchema(schema)} AND sequence_name = ${this._str(sequence)}
      `);
      if (!row) throw new Error(`Sequence "${sequence}" not found`);

      const users = await this._getSequenceUsers(schema, sequence);
      return {
         schema,
         name: sequence,
         comment: row.comment ?? '',
         nextValue: /\bSTART (-?\d+) (?:NO )?CYCLE\b[;\s]*$/i.exec(row.sql)?.[1] ?? '', // Its SQL goes on from the last value
         increment: row.increment,
         minValue: row.min,
         maxValue: row.max,
         cycle: row.cycle,
         usedBy: users.map(user => `${user.schema === schema ? '' : `${user.schema}.`}${user.table}.${user.name}`)
      };
   }

   async createSequence (sequence: antares.SequenceDetails) {
      const { schema, name, comment } = sequence;
      await this._transaction([
         this._ddl.createSequence(sequence),
         ...(comment ? [this._ddl.commentSequence(schema, name, comment)] : [])
      ]);
   }

   async alterSequence ({ sequence, original }: antares.AlterSequenceParams) {
      const { schema } = original;
      const isChanged = (['name', 'nextValue', 'increment', 'minValue', 'maxValue', 'cycle'] as const).some(key => sequence[key] !== original[key]);
      if (!isChanged) {
         await this.raw(this._ddl.commentSequence(schema, original.name, sequence.comment), { split: false });
         return;
      }

      // Values can have been taken since the sequence was read
      const nextValue = sequence.nextValue === original.nextValue
         ? (await this.getSequenceInformations({ schema, sequence: original.name })).nextValue
         : sequence.nextValue;
      const users = await this._getSequenceUsers(schema, original.name);
      const renamed = this._dialect.objectRef(schema, sequence.name);
      const newDefault = (user: SequenceUser) => sequence.name === original.name
         ? user.default
         : replaceSequences(user.default, (_, text) =>
            usesSequence(`nextval('${text.replaceAll('\'', '\'\'')}')`, { catalog: this.catalog, schema, name: original.name }, user.schema) ? renamed : text);

      await this._transaction(this._ddl.rebuildSequence(
         { ...sequence, schema, nextValue },
         original.name,
         users.map(user => ({ ...user, default: newDefault(user) }))
      )).catch(err => {
         throw withoutCascadeHint(err);
      });
   }

   async syncIdentities ({ schema, table, columns }: { schema: string; table: string; columns: string[] }) {
      const defaults = await this.catalogRows<{ name: string; default: string }>(`
         SELECT column_name AS name, column_default AS default
         FROM duckdb_columns() WHERE ${this._inSchema(schema)} AND table_name = ${this._str(table)} AND column_default ILIKE '%nextval(%'
      `);
      const sequences = defaults.length
         ? await this.catalogRows<{ schema: string; name: string }>(`
            SELECT schema_name AS schema, sequence_name AS name FROM duckdb_sequences() WHERE database_name = ${this._str(this.catalog)}
         `)
         : [];

      for (const column of defaults.filter(column => columns.includes(column.name))) {
         const sequence = sequences.find(sequence => usesSequence(column.default, { catalog: this.catalog, ...sequence }, schema));
         if (!sequence) continue;
         const [{ top }] = await this.catalogRows<{ top: string | null }>(`
            SELECT MAX(${this._dialect.quoteIdentifier(column.name)})::VARCHAR AS top FROM ${this._dialect.objectRef(schema, table)}
         `);
         const details = await this.getSequenceInformations({ schema: sequence.schema, sequence: sequence.name });
         if (top === null || !/^-?\d+$/.test(details.nextValue) || BigInt(details.increment) <= 0n) continue;
         // A sequence can't be moved: created again from the value after the highest one (the defaults that use it too)
         if (BigInt(details.nextValue) <= BigInt(top))
            await this.alterSequence({ sequence: { ...details, nextValue: String(BigInt(top) + BigInt(details.increment)) }, original: details });
      }
   }

   async dropSequence ({ schema, sequence }: { schema: string; sequence: string }) {
      await this.raw(this._ddl.dropSequence({ schema, name: sequence }), { split: false }).catch(err => {
         throw withoutCascadeHint(err);
      });
   }

   // Server

   async getEngines () {
      return {
         name: 'DuckDB',
         support: 'YES',
         comment: '',
         isDefault: true
      };
   }

   async getVersion () {
      const os = require('os');
      const { rows } = await this.raw<antares.QueryResult<{ version: string }>>('SELECT version() AS version');

      return {
         number: rows[0].version.replace(/^v/, ''),
         name: 'DuckDB',
         arch: process.arch,
         os: `${os.type()} ${os.release()}`
      };
   }

   async getVariables () {
      const { rows } = await this.raw<antares.QueryResult<SettingRow>>('SELECT name, value, description FROM duckdb_settings() ORDER BY name');
      return mapDuckDBSettings(rows);
   }

   async getDefaultCollation (): Promise<string | null> {
      return null;
   }

   getCollations (): null[] {
      return [];
   }

   async getUsers (): Promise<void> {
      return null;
   }

   async getProcesses (): Promise<void> {
      return null;
   }

   async killProcess (): Promise<void> {
      return null;
   }

   // Query

   killTabQuery (tabUid: string) {
      return this._connections.interruptTab(tabUid);
   }

   commitTab (tabUid: string) {
      return this._connections.commitTab(tabUid);
   }

   rollbackTab (tabUid: string) {
      return this._connections.rollbackTab(tabUid);
   }

   async isTabInTransaction (tabUid: string) {
      return this._connections.isInTransaction(tabUid);
   }

   destroyConnectionToCommit (tabUid: string) {
      return this._connections.closeTab(tabUid);
   }

   /** Rows of a result, as arrays: at most `maxRows` */
   private async _readRows (result: DuckDBResult, types: DuckDBType[], maxRows?: number): Promise<{ rows: unknown[][]; truncated: boolean }> {
      const rows: unknown[][] = [];
      const typeIds = types.map(type => type.typeId as number);

      for await (const chunk of result.yieldRows()) {
         for (const row of chunk as DuckDBValue[][]) {
            if (maxRows && rows.length === maxRows) return { rows, truncated: true };
            rows.push(row.map((value, i) => convertValue(value, typeIds[i])));
         }
      }
      return { rows, truncated: false };
   }

   /** Reads can be stopped at the rows to show; the other statements must run to the end, even if they return rows */
   private _isRead (sql: string) {
      const code = removeComments(sql, 'duckdb');
      return /^\s*(?:SELECT|FROM|VALUES|TABLE)\b/i.test(code) ||
         (/^\s*WITH\b/i.test(code) && !/\b(?:INSERT|UPDATE|DELETE|MERGE)\b/i.test(code));
   }

   /** Table and column each result column comes from, when the query is a plain read of one table */
   private async _getOrigins (sql: string, connection: DuckDBConnection, count: number): Promise<{ ref: TableRef; columns: (string | null)[] } | null> {
      const first = async (query: string) => (await connection.runAndReadAll(query)).getRowsJson()[0] as string[] | undefined;

      try {
         const origin = parseOrigin(JSON.parse((await first(`SELECT json_serialize_sql(${this._str(sql)})::VARCHAR`))[0]));
         if (!origin) return null;

         const [database, currentSchema] = await first('SELECT current_database(), current_schema()');
         if ((origin.catalog || database).toLowerCase() !== this.catalog.toLowerCase()) return null;

         const name = `lower(table_name) = lower(${this._str(origin.table)})`;
         if (!origin.schema && await first(`SELECT 1 FROM duckdb_tables() WHERE temporary AND ${name}`)) return null;

         const found = await first(`
            SELECT schema_name, table_name FROM duckdb_columns()
            WHERE database_name = ${this._str(this.catalog)} AND lower(schema_name) = lower(${this._str(origin.schema || currentSchema)}) AND ${name} LIMIT 1
         `);
         if (!found) return null;

         const ref = { schema: found[0], table: found[1] };
         const tableColumns = (await this.getTableColumns(ref)).map(column => column.name);
         return { ref, columns: resolveColumns(origin, tableColumns, count) };
      }
      catch {
         return null; // Not a statement with an origin, or the transaction of the tab is aborted
      }
   }

   /** Keys, types and generated columns of the fields read from a table */
   private async _addDetails (fields: ResultField[], ref: TableRef): Promise<{ fields: ResultField[]; keys: antares.QueryForeign[] }> {
      const columns = await this.getTableColumns(ref);
      const indexes = await this.getTableIndexes(ref);
      const keys = await this.getKeyUsage(ref) as antares.QueryForeign[];

      return {
         keys,
         fields: fields.map(field => {
            const detailed = field.orgTable && columns.find(column => column.name === field.orgName);
            if (!detailed) return field;

            // A column can be in several indexes: the strongest key wins
            const types = indexes.filter(index => index.column === field.orgName).map(index => index.type);
            const key = types.includes('PRIMARY') ? 'pri' : types.includes('UNIQUE') ? 'uni' : types.length ? 'mul' : undefined;

            return { ...field, ...detailed, key, name: field.name, alias: field.alias, length: field.length };
         })
      };
   }

   async raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      const { scripts } = this._connections;
      const params = { autocommit: true, ...args };
      const { tabUid } = params;
      const starts = params.autocommit && !!tabUid && startsTransaction(params.split === false ? [sql] : this._querySplitter(sql, 'duckdb'), 'duckdb');
      return scripts.run(tabUid, starts, () => this._raw<T>(sql, args), {
         isOpen: () => this._connections.isInTransaction(tabUid),
         close: () => this._connections.rollbackTab(tabUid)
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
         sql = removeOuterComments(sql, 'duckdb');

      const queries = (args.split ? this._querySplitter(sql, 'duckdb') : [sql]).filter(query => query.trim());
      const resultsArr: antares.QueryResult[] = [];
      const lease = await this._connections.acquire(args, queries[0]);
      const { connection } = lease;
      const startsTransaction = args.autocommit && queries.some(query => /^\s*(?:BEGIN|START)\b/i.test(removeComments(query, 'duckdb')));

      try {
         for (const [index, query] of queries.entries()) {
            const onError = failedStatement(query, index + 1, queries.length, resultsArr, { client: 'duckdb', hints: duckdbErrorHints });
            if (!args.autocommit && args.tabUid && index && endsTransaction(queries[index - 1], 'duckdb')) await this._connections.begin(connection, query);
            const timeStart = Date.now();
            const isRead = this._isRead(query);

            const result: DuckDBResult = await (args.maxRows && isRead
               ? connection.stream(query)
               : connection.run(query) as Promise<DuckDBMaterializedResult>
            ).catch(onError);

            if (/^\s*DETACH\b/i.test(query)) await this._databaseDetached(connection);

            if (result.returnType as number !== QUERY_RESULT) {
               const affectedRows = result.returnType as number === CHANGED_ROWS ? result.rowsChanged : 0;
               resultsArr.push({ rows: [], report: { affectedRows }, fields: [], keys: [], duration: Date.now() - timeStart });
               continue;
            }

            const names = result.columnNames();
            const types = result.columnTypes();
            const { rows, truncated } = await this._readRows(result, types, args.maxRows)
               .catch(onError)
               .finally(() => result.closeSync()); // Not read to the end: it would block the connection
            const duration = Date.now() - timeStart;

            const origins = (args.details || args.nest) && isRead ? await this._getOrigins(query, connection, names.length) : null;
            const prefixes = args.nest ? names.map((_name, i) => origins?.columns[i] ? `${origins.ref.table}.` : '') : [];
            const aliases = uniqueColumnNames(names, prefixes);

            let keys: antares.QueryForeign[] = [];
            let fields = names.map((name, i) => {
               const column = origins?.columns[i] ?? null;
               const table = column ? origins.ref.table : null;
               const { type, length, scale } = resultType(types[i]);
               return {
                  name,
                  alias: aliases[i],
                  orgName: column ?? name,
                  schema: column ? origins.ref.schema : args.schema,
                  table,
                  tableAlias: table,
                  orgTable: table,
                  type,
                  length: hasTime(types[i]) ? this._timePrecision(rows, i) : length,
                  numScale: scale,
                  key: undefined
               } as ResultField;
            });

            if (args.details && origins)
               ({ fields, keys } = await this._addDetails(fields, origins.ref));

            resultsArr.push({
               rows: arrayRowsToObjects(rows, aliases.map((alias, i) => `${prefixes[i] ?? ''}${alias}`)),
               report: null,
               fields: fields as antares.TableField[],
               keys,
               duration,
               ...(truncated ? { truncated } : {})
            });
         }
      }
      catch (err) {
         // Aborted by the error: nothing else could run on the connection
         if (startsTransaction) await connection.run('ROLLBACK').then(() => withRollbackNote(err), (): null => null);
         throw err;
      }
      finally {
         lease.release();
      }

      const result = resultsArr.length === 1 ? resultsArr[0] : resultsArr;
      return result as unknown as T;
   }

   private async _databaseDetached (connection: DuckDBConnection) {
      const result = await connection.runAndReadAll('SELECT database_name FROM duckdb_databases()');
      await this._connections.detached(result.getRows().map(([name]) => String(name)));
   }

   /** Most digits of the fractional seconds in a column: the types don't have a precision */
   private _timePrecision (rows: unknown[][], column: number): number {
      return rows.reduce((max, row) => Math.max(max, /\.(\d+)/.exec(String(row[column] ?? ''))?.[1].length ?? 0), 0);
   }

   async * streamRows ({ query, ...args }: { query: string } & antares.QueryParams): AsyncGenerator<RowsBatch> {
      this._logger({ cUid: this._cUid, content: query, level: 'query' });
      const lease = await this._connections.acquire({ autocommit: true, ...args });

      try {
         const result = await lease.connection.stream(query);
         try {
            const types = result.columnTypes();
            const typeIds = types.map(type => type.typeId as number);
            const fields = result.columnNames().map((name, i) => {
               const { type, length } = resultType(types[i]);
               return { name, type, length };
            });
            let rows: unknown[][] = [];
            let hasRows = false;

            // As raw(): values in the text form DuckDB reads back
            for await (const chunk of result.yieldRows()) {
               for (const row of chunk as DuckDBValue[][]) {
                  rows.push(row.map((value, i) => convertValue(value, typeIds[i])));
                  if (rows.length === STREAM_BATCH_SIZE) {
                     hasRows = true;
                     yield { fields, rows };
                     rows = [];
                  }
               }
            }
            if (rows.length || !hasRows) yield { fields, rows };
         }
         finally {
            // A result not read to the end blocks its connection
            result.closeSync();
         }
      }
      finally {
         lease.release();
      }
   }
}
