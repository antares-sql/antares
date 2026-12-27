import * as antares from 'common/interfaces/antares';
import * as exporter from 'common/interfaces/exporter';
import sql = require('mssql');

import { SQLServerClient } from '../../clients/SQLServerClient';
import { SQLServerDdl } from '../../db/engines/sqlserver/SQLServerDdl';
import { moveModule } from '../../db/engines/sqlserver/SQLServerParsers';
import { convertRow } from '../../db/engines/sqlserver/SQLServerValues';
import { DataColumn, NUMERIC_LITERAL, SqlExporter } from './SqlExporter';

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
/** CLR types and sql_variant are dumped as their binary/text value */
const AS_BINARY = ['hierarchyid', 'geography', 'geometry'];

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

   async getSqlHeader () {
      let dump = await super.getSqlHeader();
      dump += '\n\n\nSET ANSI_NULLS ON;\nSET QUOTED_IDENTIFIER ON;\nGO\n\n';

      // Not only when asked: the names of the dump need it
      if (this._options.includeSchema !== false && this.targetSchema !== 'dbo')
         dump += `IF SCHEMA_ID(${this.quoteString(this.targetSchema)}) IS NULL EXEC (${this.quoteString(`CREATE SCHEMA ${this.quoteName(this.targetSchema)}`)});\nGO\n`;

      return dump;
   }

   /** The foreign keys referencing the table are dropped first: SQL Server has no DROP TABLE ... CASCADE */
   getDropTable (tableName: string) {
      const table = this.qualified(tableName);
      const objectId = `OBJECT_ID(${this.quoteString(table)})`;

      return 'DECLARE @drop nvarchar(max) = N\'\';\n' +
         'SELECT @drop += N\'ALTER TABLE \' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) + N\'.\' + QUOTENAME(OBJECT_NAME(parent_object_id)) + N\' DROP CONSTRAINT \' + QUOTENAME(name) + N\';\' ' +
         `FROM sys.foreign_keys WHERE referenced_object_id = ${objectId};\n` +
         'EXEC (@drop);\n' +
         `DROP TABLE IF EXISTS ${table};\nGO`;
   }

   async getCreateTable (tableName: string) {
      const ref = { schema: this.schemaName, table: tableName };
      const fields = await this._client.getTableColumns(ref);
      const indexRows = await this._client.getTableIndexes(ref);
      const indexes = indexRows.reduce((acc, row) => {
         const index = acc.find(i => i.name === row.name);
         if (index) index.fields.push(row.column);
         else acc.push({ name: row.name, type: row.type, fields: [row.column], ...(row.where ? { where: row.where } : {}) });
         return acc;
      }, [] as antares.TableIndex[]);
      const checks = await this._client.getTableChecks(ref);
      const options = await this._client.getTableOptions(ref) as { comment?: string };

      // Foreign keys: after all the tables, whose order doesn't follow the references
      const keys = await this._client.getKeyUsage(ref);
      for (const key of keys) {
         const foreign = { ...key, table: tableName, refSchema: key.refSchema === this.schemaName ? this.targetSchema : key.refSchema };
         this._postTablesSql += `${this._ddl.addForeignKey(this.targetSchema, tableName, foreign as antares.TableForeign)};\nGO\n`;
      }

      const create = this._ddl.createTable({
         schema: this.targetSchema,
         fields: fields as unknown as antares.TableField[],
         indexes,
         foreigns: [],
         checks,
         options: { name: tableName, comment: options.comment }
      });

      return `${create};\nGO`;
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

      return columns.map(column => {
         const quoted = this.quoteName(column.name);
         let select = quoted;
         if (EXACT_NUMBERS.includes(column.type))
            select = column.type === 'float' || column.type === 'real' ? `CONVERT(varchar(64), ${quoted}, 3)` : `CONVERT(varchar(64), ${quoted})`;
         else if (AS_BINARY.includes(column.type))
            select = `CAST(${quoted} AS varbinary(max))`;
         else if (column.type === 'sql_variant')
            select = `CAST(${quoted} AS nvarchar(max))`;

         return {
            name: column.name,
            select,
            format: NUMBERS.includes(column.type)
               ? (value: unknown) => value === null || value === undefined
                  ? 'NULL'
                  : NUMERIC_LITERAL.test(String(value)) ? String(value) : this.quoteString(String(value))
               : (value: unknown) => this.formatValue(value, v => this.quoteString(v), data => this._client.dialect.blobLiteral(data))
         };
      });
   }

   /** Values of identity columns need IDENTITY_INSERT (one table at a time) */
   private async _hasIdentity (tableName: string) {
      return (await this._tableColumns(tableName)).some(column => column.isIdentity);
   }

   async writeTableData (tableName: string) {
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

   /** Rows streamed by the driver, paused while the file is written */
   async * streamRows (tableName: string, columns: DataColumn[]): AsyncIterable<unknown[]> {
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
    * only its header changes, not the names in the body
    */
   private async _modules (types: string[], drop: string) {
      const { rows } = await this._client.raw<antares.QueryResult<{ name: string; definition: string }>>(`
         SELECT o.name, OBJECT_DEFINITION(o.object_id) AS definition
         FROM sys.objects o
         WHERE o.schema_id = SCHEMA_ID(${this.quoteString(this.schemaName)}) AND o.type IN (${types.map(t => `'${t}'`).join(', ')})
         AND o.is_ms_shipped = 0
         ORDER BY o.create_date, o.object_id
      `);

      const isMoved = this.targetSchema !== this.schemaName;

      return rows
         .filter(row => row.definition)
         .map(row => ({ name: row.name, definition: isMoved ? moveModule(row.definition, this.quoteName(this.targetSchema)) : row.definition }))
         .map(row => `DROP ${drop} IF EXISTS ${this.qualified(row.name)};\nGO\n${row.definition.trim()}\nGO\n`)
         .join('\n');
   }

   async getFunctions () {
      return this._modules(['FN', 'IF', 'TF'], 'FUNCTION');
   }

   async getViews () {
      return this._modules(['V'], 'VIEW');
   }

   async getTriggers () {
      return this._modules(['TR'], 'TRIGGER');
   }

   async getRoutines () {
      return this._modules(['P'], 'PROCEDURE');
   }
}
