import * as antares from 'common/interfaces/antares';
import * as exporter from 'common/interfaces/exporter';
import { removeComments } from 'common/libs/sqlScanner';
import { groupTableIndexes } from 'common/libs/tableIndexes';
import sql = require('mssql');

import { SQLServerClient } from '../../clients/SQLServerClient';
import { groupForeigns } from '../../db/core/DdlGenerator';
import { canSeePolicies, readPolicies } from '../../db/engines/sqlserver/securityPolicies';
import { SQLServerDdl } from '../../db/engines/sqlserver/SQLServerDdl';
import { moveModule, movePredicate } from '../../db/engines/sqlserver/SQLServerParsers';
import { convertRow } from '../../db/engines/sqlserver/SQLServerValues';
import { typedVariant, variantLiteral } from '../../db/engines/sqlserver/variants';
import { DataColumn, SqlExporter, TableReference } from './SqlExporter';

/** A column read for the INSERT statements */
interface ColumnInfo {
   name: string;
   type: string;
   scale: number;
   isIdentity: boolean;
}

/** Read as text: the driver would turn them into JavaScript numbers, losing digits */
const EXACT_NUMBERS = ['decimal', 'numeric', 'money', 'smallmoney', 'bigint', 'float', 'real'];
const NUMBERS = [...EXACT_NUMBERS, 'int', 'smallint', 'tinyint', 'bit'];
const DATES = ['datetime', 'smalldatetime', 'datetime2', 'datetimeoffset'];
/** CLR types are dumped as their binary value */
const AS_BINARY = ['hierarchyid', 'geography', 'geometry'];

/** Created as in the table editor, the others with statements of their own */
const ROW_INDEXES = ['CLUSTERED', 'NONCLUSTERED'];

/** Rows buffered while the file is written */
const HIGH_WATER_MARK = 1000;

/**
 * T-SQL dump: every statement ends with a GO batch separator (the importer runs one batch at a time,
 * CREATE VIEW/PROCEDURE/FUNCTION/TRIGGER must be alone in their batch). Foreign keys are created after
 * all the tables, identity values are inserted with IDENTITY_INSERT.
 * Names are always qualified, a session has no current schema: the dump goes in the one of the option targetSchema.
 */
export default class SQLServerExporter extends SqlExporter {
   protected _client: SQLServerClient;
   protected _maxInsertRows = 1000;
   protected _statementEnd = ';\nGO\n';
   private readonly _ddl = new SQLServerDdl();
   /** Single connection of the dump */
   private _pool?: sql.ConnectionPool;
   private readonly _columns = new Map<string, Promise<ColumnInfo[]>>();
   /** Tables with security policies */
   private _secured: string[] = [];

   constructor (client: SQLServerClient, tables: exporter.TableParams[], options: exporter.ExportOptions) {
      super(tables, options);
      this._client = client;
   }

   get host () {
      return this._client.host;
   }

   quoteName (name: string) {
      return this._client.dialect.quoteIdentifier(name);
   }

   quoteString (value: string) {
      return this._client.dialect.quoteString(value);
   }

   /** Name written in the dump */
   qualified (name: string) {
      return `${this.quoteName(this.targetSchema)}.${this.quoteName(name)}`;
   }

   /** Name of the object to read */
   private _source (name: string) {
      return `${this.quoteName(this.schemaName)}.${this.quoteName(name)}`;
   }

   async prepare () {
      this._pool = await this._client.getConnection();
   }

   async cleanup () {
      const pool = this._pool;
      this._pool = undefined;
      await pool?.close().catch((): null => null);
   }

   protected async _readReferences () {
      const { rows } = await this._client.raw<antares.QueryResult<TableReference>>(`
         SELECT DISTINCT t.name AS [table], rt.name AS [refTable]
         FROM sys.foreign_keys fk
         JOIN sys.tables t ON t.object_id = fk.parent_object_id
         JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id AND rt.schema_id = t.schema_id
         WHERE fk.is_disabled = 0 AND t.schema_id = SCHEMA_ID(${this.quoteString(this.schemaName)})
         ORDER BY 1, 2
      `);
      return rows;
   }

   async getSqlHeader () {
      let dump = await super.getSqlHeader();
      dump += '\n\n\nSET ANSI_NULLS ON;\nSET QUOTED_IDENTIFIER ON;\nGO\n\n';

      // Not only when asked: the names of the dump need it
      if (this._options.includeSchema !== false && this.targetSchema !== 'dbo')
         dump += `IF SCHEMA_ID(${this.quoteString(this.targetSchema)}) IS NULL EXEC (${this.quoteString(`CREATE SCHEMA ${this.quoteName(this.targetSchema)}`)});\nGO\n`;

      return dump + await this._skippedObjects() + await this._addPolicies();
   }

   /**
    * Sequences, synonyms and types are not in the dumps: the ones used by its tables are told, also of other schemas, and all
    * the ones of the schema when the dump has code too, that can use them
    */
   private async _skippedObjects () {
      const tables = this._tables.filter(({ includeStructure }) => includeStructure).map(({ table }) => this.quoteString(this._source(table)));
      const hasCode = Object.values(this._options.includes).some(Boolean);
      if (!tables.length && !hasCode) return '';

      const isInSchema = (column: string) => hasCode ? `${column} = SCHEMA_ID(${this.quoteString(this.schemaName)})` : '1 = 0';
      const isUsed = (from: string, condition: string) => tables.length
         ? `EXISTS (SELECT 1 FROM ${from} WHERE c.${from.includes('default') ? 'parent_object_id' : 'object_id'} IN (${tables.map(table => `OBJECT_ID(${table})`).join(', ')}) AND ${condition})`
         : '1 = 0';
      // Not from sys.sql_expression_dependencies: only the owners of the database can read it
      const sequenceName = 'QUOTENAME(SCHEMA_NAME(o.schema_id)) + N\'.\' + QUOTENAME(o.name)';
      const { rows } = await this._client.raw<antares.QueryResult<{ schema: string; name: string; type: string }>>(`
         SELECT SCHEMA_NAME(o.schema_id) AS [schema], o.name, CASE WHEN o.type = 'SO' THEN 'SEQUENCE' ELSE 'SYNONYM' END AS type
         FROM sys.objects o
         WHERE o.type IN ('SO', 'SN') AND (${isInSchema('o.schema_id')}
            OR (o.type = 'SO' AND ${isUsed('sys.default_constraints c', `c.definition LIKE '%NEXT VALUE FOR%' AND CHARINDEX(${sequenceName}, c.definition) > 0`)}))
         UNION ALL
         SELECT SCHEMA_NAME(t.schema_id), t.name, 'TYPE'
         FROM sys.types t
         WHERE t.is_user_defined = 1 AND (${isInSchema('t.schema_id')} OR ${isUsed('sys.columns c', 'c.user_type_id = t.user_type_id')})
         ORDER BY 3, 1, 2
      `);

      return rows.map(({ schema, name, type }) => this._skippedObject(type, schema === this.schemaName ? name : `${schema}.${name}`)).join('');
   }

   /**
    * Security policies of the tables, written at the end: they need their functions, and could refuse the rows. In the
    * schema of the dump also the ones that are in another. Answers with a comment if this user can't know them.
    */
   private async _addPolicies () {
      const structures = this._tables.filter(({ includeStructure }) => includeStructure).map(({ table }) => table);
      if (!await canSeePolicies(this._client)) {
         if (!structures.length) return '';
         this._options.copy?.onWarning({ code: 'policiesUnknown', schema: this.schemaName });
         return `${this.buildComment('This user can\'t see the security policies: if the tables have some, they are not in this dump')}\n`;
      }

      this._secured = (await readPolicies(this._client, this.schemaName, this._tables.map(({ table }) => table)))
         .flatMap(({ predicates }) => predicates.map(({ table }) => table));

      const policies = await readPolicies(this._client, this.schemaName, structures);
      if (!policies.length) return '';
      this._postExtrasSql += `${this.buildComment('Dump of security policies\n------------------------------------------------------------')}\n\n`;
      for (const { name, predicates, ...policy } of policies) {
         const moved = predicates.map(({ table, definition, ...predicate }) => ({
            ...predicate,
            table: this.qualified(table),
            definition: movePredicate(definition, this.schemaName, this.quoteName(this.targetSchema))
         }));
         // A copy never changes a policy of the destination, and has to know that it created this one
         const create = this._ddl.createSecurityPolicy(this.qualified(name), { ...policy, predicates: moved }, !this._options.copy);
         this._postExtrasSql += `${this._ddl.dropEmptyPolicy(this.qualified(name))};\nGO\n${create};\nGO\n`;
      }
      return '';
   }

   /** The foreign keys referencing the table are dropped first: SQL Server has no DROP TABLE ... CASCADE */
   getDropTable (tableName: string) {
      const table = this.qualified(tableName);
      return `${this._secured.includes(tableName) ? this._ddl.dropSecuredTable(table) : this._ddl.dropReferencedTable(table)};\nGO`;
   }

   async getCreateTable (tableName: string) {
      const ref = { schema: this.schemaName, table: tableName };
      const fields = await this._client.getTableColumns(ref);
      if (!fields.length) throw this._missingTable(tableName);
      const indexRows = (await this._client.getTableIndexes(ref)).filter(row => ROW_INDEXES.includes(row.indexType));
      const indexes = groupTableIndexes(indexRows);
      const checks = await this._client.getTableChecks(ref);
      const options = await this._client.getTableOptions(ref) as { comment?: string };

      // Foreign keys: after all the tables, whose order doesn't follow the references
      const keys = await this._client.getKeyUsage(ref) as antares.TableForeign[];
      for (const group of groupForeigns(keys)) {
         const [{ refSchema, refTable }] = group;
         const isInternal = refSchema === this.schemaName;
         if (isInternal && !this._canReference(tableName, refTable)) continue;
         const foreign = group.map(key => ({ ...key, table: tableName, refSchema: isInternal ? this.targetSchema : refSchema }));
         this._postTablesSql += `${this._ddl.addForeignKey(this.targetSchema, tableName, foreign)};\nGO\n`;
      }

      const statements = this._ddl.createTableStatements({
         schema: this.targetSchema,
         fields: fields as unknown as antares.TableField[],
         indexes,
         foreigns: [],
         checks,
         options: { name: tableName, comment: options.comment }
      });

      // One batch each: a copy knows that the table was created also when one of its indexes fails
      return [...statements, ...await this._otherIndexes(tableName)].map(statement => `${statement};\nGO`).join('\n');
   }

   /** XML indexes, the primary ones first. A comment in place of the spatial and columnstore ones, that have options of their own */
   private async _otherIndexes (tableName: string) {
      const { rows } = await this._client.raw<antares.QueryResult<{ name: string; type: string; column: string; primary: string | null; use: string | null }>>(`
         SELECT i.name, i.type_desc AS type, p.name AS [primary], x.secondary_type_desc AS [use],
            (SELECT TOP 1 c.name FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
               WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id ORDER BY ic.index_column_id) AS [column]
         FROM sys.indexes i
         LEFT JOIN sys.xml_indexes x ON x.object_id = i.object_id AND x.index_id = i.index_id
         LEFT JOIN sys.indexes p ON p.object_id = x.object_id AND p.index_id = x.using_xml_index_id
         WHERE i.object_id = OBJECT_ID(${this.quoteString(this._source(tableName))}) AND i.type > 2 AND i.is_hypothetical = 0
         ORDER BY CASE WHEN p.name IS NULL THEN 0 ELSE 1 END, i.index_id
      `);

      const statements: string[] = [];
      for (const index of rows) {
         if (index.type === 'XML') {
            const on = `INDEX ${this.quoteName(index.name)} ON ${this.qualified(tableName)} (${this.quoteName(index.column)})`;
            statements.push(index.primary
               ? `CREATE XML ${on} USING XML INDEX ${this.quoteName(index.primary)} FOR ${index.use}`
               : `CREATE PRIMARY XML ${on}`);
         }
         else
            this._skipIndex(tableName, index.name, index.type);
      }
      return statements;
   }

   private _skipIndex (table: string, index: string, type: string) {
      this._options.copy?.onWarning({ code: 'indexSkipped', table, index, type });
      this._postTablesSql += `${this.buildComment(`The index ${index} (${type}) of the table ${table} is not in this dump`)}\n`;
   }

   /** Columns with a value of their own: computed and rowversion columns can't be inserted */
   private _tableColumns (tableName: string) {
      if (!this._columns.has(tableName)) {
         this._columns.set(tableName, this._client.raw<antares.QueryResult<ColumnInfo>>(`
            SELECT c.name, COALESCE(TYPE_NAME(c.system_type_id), TYPE_NAME(c.user_type_id)) AS type, c.scale, c.is_identity AS isIdentity
            FROM sys.columns c
            WHERE c.object_id = OBJECT_ID(${this.quoteString(this._source(tableName))})
            AND c.is_computed = 0 AND c.system_type_id <> 189 -- rowversion
            ORDER BY c.column_id
         `).then(({ rows }) => rows));
      }
      return this._columns.get(tableName);
   }

   async getDataColumns (tableName: string): Promise<DataColumn[]> {
      const columns = await this._tableColumns(tableName);
      const { literals } = this._client.dialect;

      return columns.map(column => {
         const quoted = this.quoteName(column.name);
         let select = quoted;
         if (EXACT_NUMBERS.includes(column.type)) {
            // All the digits of the floats, and the 4 decimals of the money: only 2 otherwise
            const style = ['float', 'real'].includes(column.type) ? ', 3' : ['money', 'smallmoney'].includes(column.type) ? ', 2' : '';
            select = `CONVERT(varchar(64), ${quoted}${style})`;
         }
         else if (AS_BINARY.includes(column.type))
            select = `CAST(${quoted} AS varbinary(max))`;
         else if (column.type === 'sql_variant')
            select = typedVariant(quoted);

         return {
            name: column.name,
            select,
            format: column.type === 'sql_variant'
               ? variantLiteral
               : NUMBERS.includes(column.type)
                  ? (value: unknown) => value === null || value === undefined ? 'NULL' : literals.number(String(value))
                  : (value: unknown) => typeof value === 'string' && DATES.includes(column.type) ? literals.dateTime(value, column.type.toUpperCase()) : literals.of(value)
         };
      });
   }

   /** Values of identity columns need IDENTITY_INSERT (one table at a time) */
   private async _hasIdentity (tableName: string) {
      return (await this._tableColumns(tableName)).some(column => column.isIdentity);
   }

   async writeTableData (tableName: string) {
      const { rows: [{ id }] } = await this._client.raw<antares.QueryResult<{ id: number | null }>>(`SELECT OBJECT_ID(${this.quoteString(this._source(tableName))}) AS id`);
      if (id === null) throw this._missingTable(tableName);
      this._identity = await this._hasIdentity(tableName);
      await super.writeTableData(tableName);
   }

   private _identity = false;

   getBeforeTableData (tableName: string) {
      return this._identity ? `SET IDENTITY_INSERT ${this.qualified(tableName)} ON;\nGO\n` : '';
   }

   getAfterTableData (tableName: string) {
      return this._identity ? `SET IDENTITY_INSERT ${this.qualified(tableName)} OFF;\nGO\n` : '';
   }

   getInsertHead (tableName: string, columns: DataColumn[]) {
      return `INSERT INTO ${this.qualified(tableName)} (${columns.map(c => this.quoteName(c.name)).join(', ')}) VALUES`;
   }

   /**
    * The filters of a security policy hide rows to everyone, administrators too, with no error. A user may not see the policies:
    * then every table is checked, comparing its readable rows with the total that the server keeps for it.
    */
   private async _checkHiddenRows (tableName: string) {
      const source = this.quoteString(this._source(tableName));
      const { rows: [{ isFiltered }] } = await this._client.raw<antares.QueryResult<{ isFiltered: number }>>(`
         SELECT CASE WHEN COALESCE(HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'VIEW DEFINITION'), 0) = 0 OR EXISTS (
            SELECT 1 FROM sys.security_predicates p JOIN sys.security_policies s ON s.object_id = p.object_id
            WHERE s.is_enabled = 1 AND p.predicate_type = 0 AND p.target_object_id = OBJECT_ID(${source}) -- FILTER
         ) THEN 1 ELSE 0 END AS isFiltered
      `);
      if (!isFiltered) return;

      // The total has the rows of the open transactions too, so they are read. Taken twice: others can be writing in the table
      const total = `(SELECT SUM(rows) FROM sys.partitions WHERE object_id = OBJECT_ID(${source}) AND index_id IN (0, 1))`;
      const { rows: [{ hasHidden }] } = await this._client.raw<antares.QueryResult<{ hasHidden: number }>>(`
         DECLARE @before BIGINT = ${total};
         DECLARE @readable BIGINT = (SELECT COUNT_BIG(*) FROM ${this._source(tableName)} WITH (NOLOCK));
         DECLARE @after BIGINT = ${total};
         SELECT CASE WHEN @readable < @before AND @readable < @after THEN 1 ELSE 0 END AS hasHidden;
      `, { split: false });
      if (hasHidden)
         throw new Error(`Table "${tableName}" has rows that this user can't read: a security policy hides them, and they would be missing`);
   }

   /** Rows streamed by the driver, paused while the file is written */
   async * streamRows (tableName: string, columns: DataColumn[]): AsyncIterable<unknown[]> {
      await this._checkHiddenRows(tableName);
      const info = await this._tableColumns(tableName);
      const types = columns.map(column => {
         const found = info.find(c => c.name === column.name);
         return { type: found?.type, scale: found?.scale };
      });

      const request = this._pool.request();
      request.stream = true;
      request.arrayRowMode = true;

      const queue: unknown[][] = [];
      let done = false;
      let error: Error | undefined;
      let wake: (() => void) | undefined;
      const notify = () => {
         const resolve = wake;
         wake = undefined;
         resolve?.();
      };

      request.on('row', (row: unknown[]) => {
         queue.push(row);
         if (queue.length >= HIGH_WATER_MARK) request.pause();
         notify();
      });
      request.on('error', (err: Error) => {
         error = err;
         notify();
      });
      request.on('done', () => {
         done = true;
         notify();
      });
      request.query(`SELECT ${columns.map(c => c.select).join(', ')} FROM ${this._source(tableName)}`);

      try {
         while (true) {
            if (queue.length) {
               const row = queue.shift();
               if (queue.length < HIGH_WATER_MARK / 2) request.resume();
               yield convertRow(row, types);
               continue;
            }
            if (error) throw error;
            if (done) return;
            await new Promise<void>(resolve => {
               wake = resolve;
            });
         }
      }
      finally {
         if (!done) request.cancel();
      }
   }

   /**
    * Modules of the schema: OBJECT_DEFINITION gives the CREATE statement as it was written. With another target schema
    * only its header changes, not the names in the body. The ones without a text (encrypted, of an assembly, or that this user
    * can't read) are told: a comment in their place, a warning in a copy. `after` has what follows a module, by name
    */
   private async _modules (types: string[], drop: string, after = new Map<string, string>()) {
      const { rows } = await this._client.raw<antares.QueryResult<{ name: string; definition: string | null; parent: string | null }>>(`
         SELECT o.name, OBJECT_NAME(NULLIF(o.parent_object_id, 0)) AS parent, OBJECT_DEFINITION(o.object_id) AS definition
         FROM sys.objects o
         WHERE o.schema_id = SCHEMA_ID(${this.quoteString(this.schemaName)}) AND o.type IN (${types.map(t => `'${t}'`).join(', ')})
         AND o.is_ms_shipped = 0
         ORDER BY o.create_date, o.object_id
      `);

      const isMoved = this.targetSchema !== this.schemaName;

      const included = rows.filter(({ parent }) => !this._isExcluded(parent));
      const skipped = included.filter(({ definition }) => !definition).map(({ name }) => {
         this._options.copy?.onWarning({ code: 'moduleSkipped', name, type: drop });
         return `${this.buildComment(`The ${drop.toLowerCase()} ${name} is not in this dump: its code is encrypted, in an assembly, or this user can't read it`)}\n`;
      });

      const modules = included
         .filter(({ definition }) => definition)
         .map(row => ({ name: row.name, definition: isMoved ? moveModule(row.definition, this.quoteName(this.targetSchema)) : row.definition }))
         .map(row => {
            if (isMoved && this._namesSource(row.definition)) this._options.copy?.onWarning({ code: 'schemaInCode', name: row.name, schema: this.schemaName });
            return row;
         })
         .map(row => `DROP ${drop} IF EXISTS ${this.qualified(row.name)};\nGO\n${row.definition.trim()}\nGO\n${after.get(row.name) ?? ''}`);
      return [...skipped, ...modules].join('\n');
   }

   /** The code has names in the source schema: they still go there */
   private _namesSource (definition: string) {
      const names = [this.schemaName, this.quoteName(this.schemaName)].map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      return new RegExp(`(?<![\\w\\].])(?:${names.join('|')})\\s*\\.`, 'i').test(removeComments(definition, 'mssql'));
   }

   async getFunctions () {
      return this._modules(['FN', 'IF', 'TF', 'FS', 'FT'], 'FUNCTION');
   }

   async getViews () {
      const { rows } = await this._client.raw<antares.QueryResult<{ name: string }>>(`
         SELECT v.name FROM sys.views v
         WHERE v.schema_id = SCHEMA_ID(${this.quoteString(this.schemaName)}) AND EXISTS (SELECT 1 FROM sys.indexes i WHERE i.object_id = v.object_id AND i.type > 0)
      `);
      const indexes = new Map<string, string>();
      for (const { name } of rows) {
         const statements = this._ddl.createViewIndexes({
            schema: this.targetSchema, name, indexes: await this._client.getViewIndexes({ schema: this.schemaName, view: name }), isPortable: true
         });
         indexes.set(name, statements.map(({ sql: statement }) => `${statement};\nGO\n`).join(''));
      }
      return this._modules(['V'], 'VIEW', indexes);
   }

   async getTriggers () {
      return this._modules(['TR', 'TA'], 'TRIGGER');
   }

   async getRoutines () {
      return this._modules(['P', 'PC'], 'PROCEDURE');
   }
}
