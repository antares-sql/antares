import sqlite = require('better-sqlite3');
import { DATETIME, FLOAT, NUMBER, TIME } from 'common/fieldTypes';
import * as antares from 'common/interfaces/antares';
import { AttachDatabaseParams, AttachedDatabase } from 'common/interfaces/attachedDatabases';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { parseSQLitePlan, SQLitePlanRow } from 'common/libs/explain/sqlite';
import { removeOuterComments } from 'common/libs/sqlUtils';
import * as fs from 'fs';

import { batchRows } from '../db/core/batchRows';
import { AttachDatabasesCapability, DatabaseClient, DbConfigCapability, ExplainCapability, RowsBatch, SchemaIdentityCapability, StreamRowsCapability, TableDdlCapability } from '../db/core/contracts';
import { arrayRowsToObjects, uniqueColumnNames } from '../db/core/resultRows';
import { failedStatement } from '../db/core/scriptError';
import { startsTransaction, withRollbackNote } from '../db/core/scriptTransactions';
import { SQLiteConnections, SQLiteParams } from '../db/engines/sqlite/SQLiteConnections';
import { SQLiteDdl } from '../db/engines/sqlite/SQLiteDdl';
import { SQLiteDialect } from '../db/engines/sqlite/SQLiteDialect';
import { findAutoIncrementColumn, findRowidColumn, mapSQLitePragmas, normalizeNumbers, parseDeclaredType, parseGeneratedColumns, parseIndexWhere, parseTrigger, parseViewSelect, sqliteErrorHints, VARIABLE_PRAGMAS } from '../db/engines/sqlite/SQLiteParsers';
import { fileIdentity } from '../misc/fileIdentity';
import { BaseClient } from './BaseClient';

export class SQLiteClient extends BaseClient implements DatabaseClient, DbConfigCapability, TableDdlCapability, StreamRowsCapability, ExplainCapability, AttachDatabasesCapability, SchemaIdentityCapability {
   protected readonly _ddl = new SQLiteDdl();
   protected readonly _dialect = new SQLiteDialect();
   private _schema?: string;
   private readonly _connections: SQLiteConnections;
   _params: SQLiteParams;

   constructor (args: antares.ClientParams) {
      super(args);

      this._schema = null;
      this._connections = new SQLiteConnections(this._params);
   }

   /** Quoted identifier (embedded quotes doubled): object names come from the database file */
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

   async connect () {
      this._connections.connect();
   }

   /** A new handle on the database file (used by the exporter: close it when done) */
   getConnection () {
      return this._connections.open();
   }

   async getDbConfig () {
      return { ...this._params };
   }

   async getSchemaIdentity ({ schema }: { schema: string }) {
      const { rows } = await this.raw<antares.QueryResult<{ file: string }>>(`SELECT file FROM pragma_database_list WHERE name = ${this._dialect.quoteString(schema)}`);
      return JSON.stringify([rows[0]?.file ? fileIdentity(rows[0].file) : this._cUid]);
   }

   ping () {
      return this.select('1+1').run();
   }

   destroy () {
      this._connections.destroy();
   }

   use (): void {
      return null;
   }

   // Attached databases: read-only only when the connected one is (this SQLite has no other way)

   async getAttachedDatabases (): Promise<AttachedDatabase[]> {
      const { rows } = await this.raw<antares.QueryResult<{ name: string; file: string }>>('SELECT name, file FROM pragma_database_list WHERE seq > 1 ORDER BY name');
      return rows.map(({ name, file }) => ({ name, type: 'sqlite', ...(file ? { file } : {}) }));
   }

   async attachDatabase ({ name, file }: AttachDatabaseParams) {
      if (!name?.trim()) throw new Error('The attached database needs a name');
      if (!file) throw new Error('Only the files of SQLite can be attached');
      if (!fs.existsSync(file)) throw new Error(`Cannot open database "${file}": the file does not exist`); // SQLite would create it

      const attached = await this.getAttachedDatabases();
      if (['main', 'temp', ...attached.map(database => database.name)].some(other => other.toLowerCase() === name.toLowerCase()))
         throw new Error(`"${name}" is already the name of a database: choose another one`);

      // Twice in the same connection, a transaction that changes both would wait for itself
      const realPath = fs.realpathSync.native(file);
      if ([this._params.databasePath, ...attached.map(database => database.file)].some(other => other && fs.existsSync(other) && fs.realpathSync.native(other) === realPath))
         throw new Error(`"${file}" is already open in this connection`);

      await this.raw(`ATTACH DATABASE ${this._str(file)} AS ${this._id(name)}`, { split: false });
      try {
         await this.raw(`SELECT COUNT(*) FROM ${this._id(name)}.sqlite_master`, { split: false }); // It opens any file: this one reads it
         this._connections.attachToTabs(name, file);
      }
      catch (err) {
         await this.detachDatabase({ name });
         throw err;
      }
   }

   async detachDatabase ({ name }: { name: string }) {
      try {
         await this._connections.detach(name, () => this.raw(`DETACH DATABASE ${this._id(name)}`, { split: false }));
      }
      catch (err) {
         throw /is locked/i.test(String(err))
            ? new Error(`Database "${name}" is in use: commit or roll back the changes in the query tabs, then detach it again`)
            : err;
      }
   }

   async getStructure (schemas: Set<string>) {
      /* eslint-disable camelcase */
      interface ShowTableResult {
         Db?: string;
         type: string;
         name: string;
         tbl_name: string;
         rootpage:4;
         sql: string;
      }

      type ShowTriggersResult = ShowTableResult
      /* eslint-enable camelcase */

      const { rows: databases } = await this.raw<antares.QueryResult<{ seq: number; name: string; file: string }>>('SELECT * FROM pragma_database_list');

      const filteredDatabases = databases;

      const tablesArr: ShowTableResult[] = [];
      const triggersArr: ShowTriggersResult[] = [];
      let schemaSize = 0;

      for (const db of filteredDatabases) {
         if (!schemas.has(db.name)) continue;

         let { rows: tables } = await this.raw<antares.QueryResult<ShowTableResult>>(`
            SELECT * 
            FROM ${this._id(db.name)}.sqlite_master 
            WHERE type IN ('table', 'view') 
            AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
            ORDER BY name
         `, { split: false });
         if (tables.length) {
            tables = tables.map(table => {
               table.Db = db.name;
               return table;
            });
            tablesArr.push(...tables);
         }

         let { rows: triggers } = await this.raw<antares.QueryResult<ShowTriggersResult>>(`SELECT * FROM ${this._id(db.name)}.sqlite_master WHERE type='trigger'`, { split: false });
         if (triggers.length) {
            triggers = triggers.map(trigger => {
               trigger.Db = db.name;
               return trigger;
            });
            triggersArr.push(...triggers);
         }
      }

      const attachedInfo = ({ seq, name, file }: typeof databases[number]): { attached?: AttachedDatabase } =>
         seq > 1 ? { attached: { name, type: 'sqlite', ...(file ? { file } : {}) } } : {};

      return filteredDatabases.map(db => {
         if (schemas.has(db.name)) {
            // TABLES
            const remappedTables = tablesArr.filter(table => table.Db === db.name).map(table => {
               const tableSize = 0;
               schemaSize += tableSize;

               return {
                  name: table.name,
                  type: table.type,
                  rows: false,
                  size: false
               };
            });

            // TRIGGERS
            const remappedTriggers = triggersArr.filter(trigger => trigger.Db === db.name).map(trigger => {
               return {
                  name: trigger.name,
                  table: trigger.tbl_name
               };
            });

            return {
               name: db.name,
               ...attachedInfo(db),
               size: schemaSize,
               tables: remappedTables,
               functions: [] as null[],
               procedures: [] as null[],
               triggers: remappedTriggers,
               schedulers: [] as null[]
            };
         }
         else {
            return {
               name: db.name,
               ...attachedInfo(db),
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

   // The pragma functions take the database as their second argument: before their name ("db".pragma_...) it's ignored,
   // and they answer about the first table with that name, of any database

   async getTableColumns ({ schema, table }: { schema: string; table: string }) {
      interface TableColumnsResult {
         cid: number;
         name: string;
         type: string;
         notnull: 0 | 1;
         // eslint-disable-next-line camelcase
         dflt_value: string;
         pk: 0 | 1;
         /** table_xinfo: 2 virtual generated, 3 stored generated (1: hidden columns of virtual tables) */
         hidden: number;
      }
      const { rows: xfields } = await this.raw<antares.QueryResult<TableColumnsResult>>(`SELECT * FROM pragma_table_xinfo(${this._str(table)}, ${this._str(schema)})`, { split: false });
      const fields = xfields.filter(field => Number(field.hidden) !== 1);
      const { rows: [definition] } = await this.raw<antares.QueryResult<{ sql: string }>>(`SELECT sql FROM ${this._id(schema)}.sqlite_master WHERE type = 'table' AND name = ${this._str(table)}`, { split: false });
      const autoIncrementColumn = findAutoIncrementColumn(definition?.sql, fields);
      const rowidColumn = autoIncrementColumn ? null : findRowidColumn(definition?.sql, fields);
      const generated = fields.some(field => Number(field.hidden) > 1) ? parseGeneratedColumns(definition?.sql) : {};

      return fields.map(field => {
         const [type, length]: [string, number?] = field.type.includes('(')
            ? field.type.replace(')', '').split('(').map((el: string | number) => {
               if (!isNaN(Number(el))) el = Number(el);
               return el;
            }) as [string, number?]
            : [field.type, null];

         return {
            name: field.name,
            key: null as null,
            type: type.trim(),
            schema: schema,
            table: table,
            numLength: [...NUMBER, ...FLOAT].includes(type) ? length : null,
            datePrecision: null as null,
            charLength: ![...NUMBER, ...FLOAT].includes(type) ? length : null,
            nullable: !field.notnull,
            unsigned: null as null,
            zerofill: null as null,
            order: typeof field.cid === 'string' ? +field.cid + 1 : field.cid + 1,
            default: field.dflt_value,
            charset: null as null,
            collation: null as null,
            autoIncrement: field.name === autoIncrementColumn,
            onUpdate: null as null,
            comment: '',
            ...field.name === rowidColumn ? { isIdentity: true } : {},
            ...Number(field.hidden) > 1
               ? { generated: generated[field.name] ?? '', generatedStorage: Number(field.hidden) === 3 ? 'STORED' as const : 'VIRTUAL' as const }
               : {}
         };
      });
   }

   async getTableApproximateCount ({ schema, table }: { schema: string; table: string }): Promise<number> {
      const { rows } = await this.raw(`SELECT COUNT(*) AS count FROM ${this._id(schema)}.${this._id(table)}`, { split: false });

      return rows.length ? rows[0].count : 0;
   }

   /** CREATE TABLE followed by the CREATE INDEX statements of the table, as stored in sqlite_master */
   async getTableDll ({ schema, table }: { schema: string; table: string }) {
      const { rows } = await this.raw<antares.QueryResult<{ sql: string }>>(`
         SELECT sql FROM ${this._id(schema)}.sqlite_master
         WHERE tbl_name = ${this._str(table)} AND type IN ('table', 'index') AND sql IS NOT NULL
         ORDER BY type = 'index', rowid
      `, { split: false });

      return rows.map(row => `${row.sql};`).join('\n');
   }

   async getTableOptions ({ table }: { table: string }) {
      return { name: table };
   }

   async getTableIndexes ({ schema, table }: { schema: string; table: string }) {
      interface TableColumnsResult {
         type: string;
         name: string;
         // eslint-disable-next-line camelcase
         tbl_name: string;
         rootpage:4;
         sql: string;
      }

      interface ShowIndexesResult {
         seq: number;
         name: string;
         unique: 0 | 1;
         origin: string;
         partial: 0 | 1;
      }

      const remappedIndexes = [];
      const { rows: primaryKeys } = await this.raw<antares.QueryResult<TableColumnsResult>>(`SELECT * FROM pragma_table_info(${this._str(table)}, ${this._str(schema)}) WHERE pk != 0 ORDER BY pk`, { split: false });

      for (const key of primaryKeys) {
         remappedIndexes.push({
            name: 'PRIMARY',
            column: key.name,
            type: 'PRIMARY'
         });
      }

      const { rows: indexes } = await this.raw<antares.QueryResult<ShowIndexesResult>>(`SELECT * FROM pragma_index_list(${this._str(table)}, ${this._str(schema)});`, { split: false });

      for (const index of indexes) {
         const { rows: details } = await this.raw(`SELECT * FROM pragma_index_info(${this._str(index.name)}, ${this._str(schema)}) ORDER BY seqno;`, { split: false });

         let where: string = null;
         if (index.partial === 1) {
            const { rows } = await this.raw<antares.QueryResult<{ sql: string }>>(`SELECT sql FROM ${this._id(schema)}.sqlite_master WHERE type = 'index' AND name = ${this._str(index.name)}`, { split: false });
            where = parseIndexWhere(rows[0]?.sql);
         }

         for (const detail of details) {
            remappedIndexes.push({
               name: index.name,
               column: detail.name,
               indexType: null as never,
               type: index.unique === 1 ? 'UNIQUE' : 'INDEX',
               cardinality: null as never,
               comment: '',
               indexComment: '',
               ...(where ? { where } : {})
            });
         }
      }

      return remappedIndexes;
   }

   async getKeyUsage ({ schema, table }: { schema: string; table: string }) {
      /* eslint-disable camelcase */
      interface KeyResult {
         from: string;
         id: number;
         seq: number;
         table: string;
         to: string | null;
         on_update: string;
         on_delete: string;
      }
      /* eslint-enable camelcase */

      const { rows } = await this.raw<antares.QueryResult<KeyResult>>(`SELECT * FROM pragma_foreign_key_list(${this._str(table)}, ${this._str(schema)});`, { split: false });

      // "REFERENCES parent" without columns points to the primary key of parent: to is NULL
      const primaryKeys = new Map<string, string[]>();
      for (const refTable of new Set(rows.filter(row => row.to === null).map(row => row.table))) {
         const { rows: pkRows } = await this.raw<antares.QueryResult<{ name: string; pk: number }>>(`SELECT name, pk FROM pragma_table_info(${this._str(refTable)}, ${this._str(schema)}) WHERE pk > 0 ORDER BY pk;`, { split: false });
         primaryKeys.set(refTable, pkRows.map(row => row.name));
      }

      return rows.map(field => {
         return {
            schema: schema,
            table: table,
            field: field.from,
            position: field.id + 1,
            constraintPosition: null as null,
            constraintName: field.id,
            refSchema: schema,
            refTable: field.table,
            refField: field.to ?? primaryKeys.get(field.table)?.[field.seq] ?? null,
            onUpdate: field.on_update,
            onDelete: field.on_delete
         };
      });
   }

   async getUsers (): Promise<void> {
      return null;
   }

   async createTable (params: antares.CreateTableParams) {
      return await this.raw(this._ddl.createTable(params));
   }

   async alterTable (params: antares.AlterTableParams) {
      // With foreign keys enabled, dropping the table deletes its rows first: it fails, or runs the ON DELETE
      // actions of the tables that reference it. The pragma is ignored inside a transaction.
      const { rows: [pragma] } = await this.raw('PRAGMA foreign_keys');
      const enforceForeignKeys = !!pragma?.foreign_keys;
      if (enforceForeignKeys)
         await this.raw('PRAGMA foreign_keys = 0');

      try {
         await this.raw('BEGIN TRANSACTION'); // If it fails the transaction is not ours: no rollback
         try {
            await this._rebuildTable(params, enforceForeignKeys);
            await this.raw('COMMIT');
         }
         catch (err) {
            await this.raw('ROLLBACK').catch((): null => null); // SQLite may have already rolled back: keep the first error
            throw err;
         }
      }
      finally {
         if (enforceForeignKeys)
            await this.raw('PRAGMA foreign_keys = 1');
      }
   }

   /** Recreates the table with its new structure and copies its rows. Runs in the transaction of alterTable() */
   private async _rebuildTable (params: antares.AlterTableParams, checkForeignKeys: boolean) {
      const {
         table,
         schema,
         additions,
         deletions,
         changes,
         tableStructure
      } = params;

      const violations = checkForeignKeys ? await this._getForeignKeyViolations(schema, table) : null;

      const tmpName = `Antares_${table}_tmp`;
      await this.raw(`CREATE TABLE ${this._id(schema)}.${this._id(tmpName)} AS SELECT * FROM ${this._id(schema)}.${this._id(table)}`, { split: false });

      // AUTOINCREMENT counter, deleted with the table
      const sequence = await this.raw(`SELECT seq FROM ${this._id(schema)}.sqlite_sequence WHERE name = ${this._str(table)}`, { split: false })
         .then(({ rows }) => rows[0]?.seq ?? null)
         .catch((): null => null); // No sqlite_sequence table: no AUTOINCREMENT in the database

      // Get table triggers before drop
      const { rows: triggers } = await this.raw(`SELECT * FROM ${this._id(schema)}.sqlite_master WHERE type='trigger' AND tbl_name = ${this._str(table)}`, { split: false });
      const remappedTriggers = triggers.map(row => ({ schema, ...parseTrigger(row.sql, row.name) }));

      await this.dropTable(params);

      // A new name is set at the end by RENAME, which updates the foreign keys of the other tables.
      // Not if only its case changes: RENAME refuses it, and the foreign keys still match
      const isRenamed = tableStructure.name.toLowerCase() !== table.toLowerCase();

      const createTableParams = {
         schema: schema,
         fields: tableStructure.fields,
         foreigns: tableStructure.foreigns,
         indexes: tableStructure.indexes.filter(index => !index.name.includes('sqlite_autoindex')),
         options: { name: isRenamed ? table : tableStructure.name }
      };
      await this.createTable(createTableParams);
      const insertFields = createTableParams.fields
         .filter(field => {
            return (
               !field.generated && // Computed by the new table
               additions.every(add => add.name !== field.name) &&
               deletions.every(del => del.name !== field.name)
            );
         })
         .reduce((acc, curr) => {
            acc.push(this._id(curr.name));
            return acc;
         }, []);

      const selectFields = insertFields.map(field => {
         const renamedField = changes.find(change => this._id(change.name) === field);
         if (renamedField)
            return this._id(renamedField.orgName);
         return field;
      });

      await this.raw(`INSERT INTO ${this._id(schema)}.${this._id(createTableParams.options.name)} (${insertFields.join(',')}) SELECT ${selectFields.join(',')} FROM ${this._id(schema)}.${this._id(tmpName)}`, { split: false });

      await this.dropTable({ schema: schema, table: tmpName });

      if (sequence !== null && tableStructure.fields.some(field => field.autoIncrement)) {
         const name = this._str(createTableParams.options.name);
         await this.raw(`DELETE FROM ${this._id(schema)}.sqlite_sequence WHERE name = ${name}`, { split: false });
         await this.raw(`INSERT INTO ${this._id(schema)}.sqlite_sequence (name, seq) VALUES (${name}, ${Number(sequence)})`, { split: false });
      }

      // Recreates triggers
      for (const trigger of remappedTriggers)
         await this.createTrigger(trigger);

      if (isRenamed)
         await this.raw(this._ddl.renameTable({ schema, table, name: tableStructure.name }), { split: false });

      if (violations) {
         for (const [name, count] of violations) {
            if (count === null) continue;
            const checked = name === table ? tableStructure.name : name;
            if (await this._countForeignKeyViolations(schema, checked) > count)
               throw new Error(`FOREIGN KEY constraint failed: rows of table "${checked}" would reference missing rows`);
         }
      }
   }

   /**
    * Rows violating a foreign key in the table and in the ones that reference it, by table name.
    * null: the table can't be checked (its foreign keys point to columns that are not a key)
    */
   private async _getForeignKeyViolations (schema: string, table: string) {
      const { rows } = await this.raw<antares.QueryResult<{ name: string }>>(`SELECT DISTINCT m.name FROM ${this._id(schema)}.sqlite_master m JOIN pragma_foreign_key_list(m.name, ${this._str(schema)}) f WHERE m.type = 'table' AND f."table" = ${this._str(table)} COLLATE NOCASE`, { split: false });

      const violations = new Map<string, number | null>();
      for (const name of new Set([table, ...rows.map(row => row.name)]))
         violations.set(name, await this._countForeignKeyViolations(schema, name).catch((): null => null));

      return violations;
   }

   private async _countForeignKeyViolations (schema: string, table: string) {
      const { rows } = await this.raw<antares.QueryResult<{ violations: number }>>(`SELECT COUNT(*) AS violations FROM pragma_foreign_key_check(${this._str(table)}, ${this._str(schema)})`, { split: false });
      return Number(rows[0]?.violations ?? 0);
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
      const sql = `SELECT "sql" FROM ${this._id(schema)}.sqlite_master WHERE "type"='view' AND name=${this._str(view)}`;
      const results = await this.raw(sql, { split: false });

      return results.rows.map(row => ({ sql: parseViewSelect(row.sql), name: view }))[0];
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

   async getTriggerInformations ({ schema, trigger }: { schema: string; trigger: string }) {
      const sql = `SELECT "sql" FROM ${this._id(schema)}.sqlite_master WHERE "type"='trigger' AND name=${this._str(trigger)}`;
      const results = await this.raw(sql, { split: false });

      return results.rows.map(row => parseTrigger(row.sql, trigger))[0];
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

   async getEngines () {
      return {
         name: 'SQLite',
         support: 'YES',
         comment: '',
         isDefault: true
      };
   }

   /** EXPLAIN QUERY PLAN on the connection of the tab: the steps only (SQLite gives no rows, costs or timings) */
   async explainQuery ({ query, schema, tabUid, autocommit }: ExplainParams): Promise<QueryPlan> {
      const statement = query.trim().replace(/;\s*$/, '');
      const { rows } = await this.raw<antares.QueryResult<SQLitePlanRow>>(`EXPLAIN QUERY PLAN ${statement}`, { schema, tabUid, autocommit, split: false });
      return parseSQLitePlan(rows);
   }

   async getVersion () {
      const os = require('os');
      const sql = 'SELECT sqlite_version() AS version';
      const { rows } = await this.raw(sql);

      return {
         number: rows[0].version,
         name: 'SQLite',
         arch: process.arch,
         os: `${os.type()} ${os.release()}`
      };
   }

   async getProcesses (): Promise<void> {
      return null;
   }

   async killProcess (): Promise<void> {
      return null;
   }

   async commitTab (tabUid: string) {
      this._connections.commitTab(tabUid);
   }

   async rollbackTab (tabUid: string) {
      this._connections.rollbackTab(tabUid);
   }

   async isTabInTransaction (tabUid: string) {
      return this._connections.isInTransaction(tabUid);
   }

   destroyConnectionToCommit (tabUid: string) {
      this._connections.closeTab(tabUid);
   }

   async raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      const { scripts } = this._connections;
      const params = { autocommit: true, ...args };
      const { tabUid } = params;
      const starts = params.autocommit && !!tabUid && startsTransaction(params.split === false ? [sql] : this._querySplitter(sql, 'sqlite'), 'sqlite');
      return scripts.run(tabUid, starts, () => this._raw<T>(sql, args), {
         isOpen: () => this._connections.isInTransaction(tabUid),
         close: () => this._connections.closeTab(tabUid)
      });
   }

   hasOpenTransaction (tabUid: string) {
      return this._connections.scripts.has(tabUid);
   }

   private async _raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams) {
      this._logger({ cUid: this._cUid, content: sql, level: 'query' });// TODO: replace BLOB content with a placeholder

      args = {
         nest: false,
         details: false,
         split: true,
         comments: true,
         autocommit: true,
         ...args
      };

      if (!args.comments)
         sql = removeOuterComments(sql, 'sqlite');

      const resultsArr: antares.QueryResult[] = [];
      let paramsArr = [];
      const queries = args.split
         ? this._querySplitter(sql, 'sqlite')
         : [sql];

      const { connection } = this._connections.acquire(args, queries.find(query => query));
      const undoScript = this._connections.beforeScript(connection);

      // Statements of the script, to tell where it stopped if one fails
      const statementCount = queries.filter(statement => statement).length;
      let statementIndex = 0;

      for (const query of queries) {
         if (!query) continue;
         statementIndex++;
         if (statementIndex > 1) this._connections.begin(connection, args, query);
         const timeStart = new Date();
         let timeStop;
         const keysArr: antares.QueryForeign[] = [];
         let truncated = false;

         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const { rows, report, fields, keys, duration }: any = await new Promise((resolve, reject) => {
            (async () => {
               let queryRunResult: sqlite.RunResult;
               // eslint-disable-next-line @typescript-eslint/no-explicit-any
               let queryAllResult: any[];
               let affectedRows;
               let fields;
               const detectedTypes: Record<string, string> = {};
               let aliases: string[] = [];

               try {
                  const stmt = connection.prepare(query);

                  if (stmt.reader) {
                     fields = stmt.columns();
                     // Array rows: object rows would lose columns with the same name
                     aliases = uniqueColumnNames(fields.map(field => field.name));
                     // Read integers as BigInt so values beyond 2^53 are not rounded (they may be primary keys)
                     const reader = stmt.safeIntegers(true).raw(true);
                     let arrayRows: unknown[][];
                     if (args.maxRows) { // Stops reading at the first row beyond the limit
                        arrayRows = [];
                        for (const row of reader.iterate() as IterableIterator<unknown[]>) {
                           if (arrayRows.length === args.maxRows) {
                              truncated = true;
                              break; // Closes the iterator: the statement is reset
                           }
                           arrayRows.push(row);
                        }
                     }
                     else
                        arrayRows = reader.all() as unknown[][];
                     queryAllResult = arrayRowsToObjects(arrayRows, aliases).map(normalizeNumbers);

                     if (queryAllResult.length) {
                        aliases.forEach(alias => {
                           detectedTypes[alias] = typeof queryAllResult[0][alias];
                        });
                     }
                  }
                  else {
                     queryRunResult = stmt.run();
                     affectedRows = queryRunResult.changes;
                  }
               }
               catch (err) {
                  reject(err);
               }

               timeStop = new Date();

               let remappedFields = fields
                  ? fields.map((field, i) => {
                     const alias = aliases[i] ?? field.name;
                     let [parsedType, length] = parseDeclaredType(field.type);

                     if ([...TIME, ...DATETIME].includes(parsedType)) {
                        const firstNotNull = queryAllResult.find(res => res[alias] !== null);
                        if (firstNotNull && String(firstNotNull[alias]).includes('.'))
                           length = String(firstNotNull[alias]).split('.').pop().length;
                     }

                     return {
                        name: field.name,
                        alias,
                        orgName: field.column,
                        schema: field.database,
                        table: field.table,
                        tableAlias: field.table,
                        orgTable: field.table,
                        type: field.type !== null ? parsedType : detectedTypes[alias],
                        length,
                        key: undefined as string,
                        generated: undefined as string,
                        generatedStorage: undefined as 'VIRTUAL' | 'STORED'
                     };
                  }).filter(Boolean)
                  : [];

               if (args.details) {
                  paramsArr = remappedFields.map(field => {
                     return {
                        table: field.table,
                        schema: field.schema
                     };
                  }).filter((val, i, arr) => arr.findIndex(el => el.schema === val.schema && el.table === val.table) === i);

                  for (const paramObj of paramsArr) {
                     if (!paramObj.table || !paramObj.schema) continue;

                     try {
                        const indexes = await this.getTableIndexes(paramObj);
                        // Generated columns are read only in the results
                        const generated = (await this.getTableColumns(paramObj)).filter(column => column.generated);

                        remappedFields = remappedFields.map(field => {
                           // A column can be in several indexes: the strongest key wins
                           const types = indexes.filter(index => index.column === field.name).map(index => index.type);
                           if (field.table === paramObj.table && field.schema === paramObj.schema) {
                              const column = generated.find(c => c.name === field.orgName);
                              if (column) field = { ...field, generated: column.generated, generatedStorage: column.generatedStorage };
                              if (types.length) {
                                 const key = types.includes('PRIMARY') ? 'pri' : types.includes('UNIQUE') ? 'uni' : 'mul';
                                 field = { ...field, key };
                              }
                           }

                           return field;
                        });

                        // Key usage (foreign keys)
                        keysArr.push(...await this.getKeyUsage(paramObj) as unknown as antares.QueryForeign[]);
                     }
                     catch (err) {
                        reject(err);
                     }
                  }
               }

               resolve({
                  duration: timeStop.getTime() - timeStart.getTime(),
                  rows: Array.isArray(queryAllResult) ? queryAllResult.some(el => Array.isArray(el)) ? [] : queryAllResult : false,
                  report: affectedRows !== undefined ? { affectedRows } : null,
                  fields: remappedFields,
                  keys: keysArr
               });
            })();
         }).catch(err => {
            if (undoScript()) withRollbackNote(err);
            return failedStatement(query, statementIndex, statementCount, resultsArr, { client: 'sqlite', hints: sqliteErrorHints })(err);
         });

         resultsArr.push({ rows, report, fields, keys, duration, ...(truncated ? { truncated } : {}) });
      }

      const result = resultsArr.length === 1 ? resultsArr[0] : resultsArr;

      return result as unknown as T;
   }

   /** PRAGMAs of the main database, read one by one: the ones this SQLite version lacks are left out */
   async getVariables () {
      const values: Record<string, unknown> = {};

      for (const pragma of VARIABLE_PRAGMAS) {
         try {
            const { rows } = await this.raw(`PRAGMA main.${pragma}`);
            values[pragma] = rows[0] ? Object.values(rows[0])[0] : undefined;
         }
         catch (_) {
            values[pragma] = undefined;
         }
      }

      return mapSQLitePragmas(values);
   }

   async getDefaultCollation (): Promise<string | null> {
      return null;
   }

   getCollations (): null[] {
      return [];
   }

   async * streamRows ({ query, ...args }: { query: string } & antares.QueryParams): AsyncGenerator<RowsBatch> {
      this._logger({ cUid: this._cUid, content: query, level: 'query' });
      args = { autocommit: true, ...args };
      // A handle reading rows can't run anything else: out of a transaction of a tab the rows are read from a handle
      // of their own, so the app keeps working meanwhile (temporary tables of the main handle are not seen)
      const own = args.autocommit || !args.tabUid ? this._connections.open() : null;
      const connection = own ?? this._connections.acquire(args).connection;

      try {
         yield * this._streamStatement(connection.prepare(query));
      }
      finally {
         own?.close();
      }
   }

   private async * _streamStatement (statement: sqlite.Statement): AsyncGenerator<RowsBatch> {
      const columns = statement.columns();
      let fields: RowsBatch['fields'];
      // As raw(): integers read as BigInt, numbers when they fit; a column without a declared type by its first value
      const fieldsOf = (first?: unknown[]) => columns.map((column, i) => {
         const [type, length] = parseDeclaredType(column.type);
         return { name: column.name, type: column.type !== null ? type : first ? typeof first[i] : undefined, length };
      });
      let hasRows = false;

      // Leaving the loop closes the iterator: the statement is reset
      for await (const rows of batchRows(statement.safeIntegers(true).raw(true).iterate() as IterableIterator<unknown[]>)) {
         hasRows = true;
         for (const row of rows) normalizeNumbers(row as unknown as Record<string, unknown>);
         fields ??= fieldsOf(rows[0]);
         yield { fields, rows };
      }
      if (!hasRows) yield { fields: fieldsOf(), rows: [] };
   }
}
