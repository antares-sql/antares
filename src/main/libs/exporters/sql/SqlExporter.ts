import { sortByReferences } from 'common/libs/conversion/foreignKeys';
import { formatDateTime } from 'common/libs/dates';

import { BaseClient } from '../../clients/BaseClient';
import { BaseExporter } from '../BaseExporter';

/** Converts a value read from the database into an SQL literal */
export type ValueFormatter = (value: unknown) => string;

/** A column whose values are written in the INSERT statements */
export interface DataColumn {
   name: string;
   /** SQL expression read in the SELECT (defaults to the quoted column name) */
   select?: string;
   format: ValueFormatter;
}

/** What ends a comment for at least one engine */
export const LINE_BREAK = /\r\n|[\r\n\u2028\u2029]/;

/** A foreign key between two tables of the exported schema */
export interface TableReference { table: string; refTable: string }

export type ExtraItem = 'functions' | 'views' | 'triggers' | 'routines' | 'schedulers';

/**
 * SQL dump: header, tables (drop, structure, data), SQL to run after the tables (foreign keys,
 * indexes...), extra items (views, triggers, routines...) and footer.
 * Engine exporters implement the statements and the reading of rows.
 */
export abstract class SqlExporter extends BaseExporter {
   protected _commentChar = '--';
   /** SQL to execute after the creation and the data of all tables */
   protected _postTablesSql = '';
   /** SQL to execute after the creation and the data of all tables */
   protected getPostTables () {
      return this._postTablesSql;
   }

   /** Rows of an INSERT ... VALUES statement can be grouped (sqlInsertAfter / sqlInsertDivider options) */
   protected _multiRowInsert = true;
   /** Tables whose rows can't be grouped, when the others can */
   protected readonly _singleRowTables = new Set<string>();
   /** Order of the extra items in the dump */
   protected _extraItemsOrder: ExtraItem[] = ['functions', 'views', 'triggers', 'routines', 'schedulers'];
   /** SQL to execute after the extra items */
   protected _postExtrasSql = '';
   /** Most rows in one INSERT statement (SQL Server accepts 1000) */
   protected _maxInsertRows = Infinity;
   /** End of an INSERT statement (SQL Server dumps add a GO batch separator) */
   protected _statementEnd = ';\n';

   /** Schema the objects are read from */
   get schemaName () {
      return this._options.schema;
   }

   /** Schema written in the dump, by the exporters that write one */
   get targetSchema () {
      return this._options.targetSchema || this._options.schema;
   }

   abstract get host (): string;

   /** Connection of the dump: its server version decides the catalog queries */
   protected abstract _client: BaseClient;

   /** Server version, read once per connection (client.serverVersion) */
   protected async _loadServerVersion () {
      return this._client.serverVersion ?? await this._client.loadServerVersion();
   }

   async getServerVersion () {
      const version = await this._loadServerVersion();
      return `${version.name} ${version.number}`;
   }

   /** Whether the server is at least this version (common/libs/versionUtils) */
   protected _serverSince (minVersion: string) {
      return this._client.isServerVersionInRange({ minVersion });
   }

   /** A trigger of a table left out of a copy */
   protected _isExcluded (table: string) {
      return !!this._options.copy?.excludedTables.includes(table);
   }

   /** False, with a warning, for a foreign key of a copy to a table the destination won't have */
   protected _canReference (table: string, refTable: string) {
      if (!this._options.copy?.missingTables.includes(refTable)) return true;
      this._options.copy.onWarning({ code: 'foreignKeySkipped', table, refTable });
      return false;
   }

   /** A type, domain, sequence... the destination of a copy already has */
   protected _isInDestination (type: string, name: string) {
      return !!this._options.copy?.existingObjects.includes(`${type} ${name}`);
   }

   /** Comment in place of an object the dumps don't have, and a warning in a copy */
   protected _skippedObject (type: string, name: string) {
      this._options.copy?.onWarning({ code: 'objectSkipped', name, type });
      return `${this.buildComment(`The ${type.toLowerCase()} ${name} is not in this dump: what uses it needs one in the destination`)}\n`;
   }

   /** The same for a view, a trigger, a procedure or a function whose code the server doesn't give */
   protected _skippedModule (type: string, name: string, reason: string) {
      this._options.copy?.onWarning({ code: 'moduleSkipped', name, type });
      return `${this.buildComment(`The ${type.toLowerCase()} ${name} is not in this dump: ${reason}`)}\n`;
   }

   /** The dump would only drop it, or be without its rows and say nothing */
   protected _missingTable (tableName: string) {
      return new Error(`Table "${tableName}" doesn't exist anymore`);
   }

   /** Identifier quoting */
   abstract quoteName (name: string): string;

   /** Opens the resources used by the dump (e.g. a connection with a consistent snapshot) */
   async prepare (): Promise<void> {
      return undefined;
   }

   /**
    * Foreign keys between the tables of the schema, that the destination checks while it gets the rows.
    * None for the engines whose dumps turn the checks off, or sort the tables by themselves.
    */
   protected async _readReferences (): Promise<TableReference[]> {
      return [];
   }

   /**
    * Tables without their structure go in the ones of the destination, that already have their foreign keys: the referenced
    * ones come first. Answers with a comment about the keys that no order satisfies.
    */
   private async _sortByReferences () {
      const withRows = this._tables.filter(({ includeContent }) => includeContent).map(({ table }) => table);
      const checked = new Set(this._tables.filter(({ includeContent, includeStructure }) => includeContent && !includeStructure).map(({ table }) => table));
      if (!checked.size) return '';

      const references = (await this._readReferences()).filter(({ table, refTable }) => checked.has(table) && withRows.includes(refTable));
      const { sorted, cut } = sortByReferences(this._tables.map(item => ({ name: item.table, item })), references);
      this._tables = sorted.map(({ item }) => item);

      const unsolved = [...cut, ...references.filter(({ table, refTable }) => table === refTable)];
      if (!unsolved.length) return '';
      return `\n\n${[
         'The rows of these tables refer to each other, or to other rows of the same table: no order of the tables satisfies',
         'their foreign keys. If the import refuses some rows, disable these foreign keys while it runs:',
         ...unsolved.map(({ table, refTable }) => `  ${table} -> ${refTable}`)
      ].map(line => this.buildComment(line)).join('\n')}`;
   }

   async dump () {
      // Before anything else: prepare() and the catalog queries depend on it
      await this._loadServerVersion();
      await this.prepare();
      const orderNotes = await this._sortByReferences();

      const { includes } = this._options;
      const extraItems = this._extraItemsOrder.filter(key => includes[key]);
      const totalTableToProcess = this._tables.filter(
         t => t.includeStructure || t.includeContent || t.includeDropStatement
      ).length;
      const processingItemCount = totalTableToProcess + extraItems.length;

      const exportState = {
         totalItems: processingItemCount,
         currentItemIndex: 0,
         currentItem: '',
         op: ''
      };

      const header = await this.getSqlHeader();
      await this.writeString(header);
      await this.writeString(`${orderNotes}\n\n\n`);

      for (const item of this._tables) {
         // user abort operation
         if (this.isCancelled) return;

         // skip item if not set to output any detail for them
         if (
            !item.includeStructure &&
            !item.includeContent &&
            !item.includeDropStatement
         )
            continue;

         exportState.currentItemIndex++;
         exportState.currentItem = item.table;
         exportState.op = 'FETCH';

         this.emitUpdate(exportState);

         const tableHeader = this.buildComment(
            `Dump of table ${item.table}\n------------------------------------------------------------`
         );
         await this.writeString(tableHeader);
         await this.writeString('\n\n');

         if (item.includeDropStatement) {
            const dropTableSyntax = this.getDropTable(item.table);
            await this.writeString(dropTableSyntax);
            await this.writeString('\n\n');
         }

         if (item.includeStructure) {
            const createTableSyntax = await this.getCreateTable(item.table);
            await this.writeString(createTableSyntax);
            await this.writeString('\n\n');
         }

         if (item.includeContent) {
            exportState.op = 'WRITE';
            this.emitUpdate(exportState);
            await this.writeTableData(item.table);
            if (this.isCancelled) return;
            await this.writeString('\n\n');
         }

         await this.writeString('\n\n');
      }

      // SQL to execute after tables creation
      const postTables = this.getPostTables();
      if (postTables) {
         await this.writeString(postTables);
         await this.writeString('\n\n');
      }

      for (const item of extraItems) {
         if (this.isCancelled) return;

         exportState.currentItemIndex++;
         exportState.currentItem = item;
         exportState.op = 'PROCESSING';
         this.emitUpdate(exportState);

         const data = await this.getExtraItem(item);
         if (data) {
            const header =
               this.buildComment(
                  `Dump of ${item}\n------------------------------------------------------------`
               ) + '\n\n';

            await this.writeString(header);
            await this.writeString(data);
            await this.writeString('\n\n');
         }
      }

      if (this._postExtrasSql) {
         await this.writeString(this._postExtrasSql);
         await this.writeString('\n\n');
      }

      const footer = await this.getFooter();
      await this.writeString(footer);
   }

   /** SQL of views, triggers, routines...: empty if the engine has none */
   protected getExtraItem (item: ExtraItem): Promise<string> {
      switch (item) {
         case 'views': return this.getViews();
         case 'triggers': return this.getTriggers();
         case 'functions': return this.getFunctions();
         case 'routines': return this.getRoutines();
         case 'schedulers': return this.getSchedulers();
         default: return Promise.resolve('');
      }
   }

   /**
    * INSERT statements of a table, streamed: rows are never all in memory.
    * The statements before/after the data are written only if the table has rows.
    */
   async writeTableData (tableName: string) {
      const columns = await this.getDataColumns(tableName);
      if (!columns.length) return;

      const { sqlInsertDivider, sqlInsertAfter } = this._options;
      const maxRows = Math.min(sqlInsertDivider === 'rows' ? Math.max(1, Number(sqlInsertAfter) || 1) : Infinity, this._maxInsertRows);
      const maxLength = sqlInsertDivider === 'bytes' ? Math.max(1, Number(sqlInsertAfter) || 1) * 1024 : Infinity;
      const insertHead = this.getInsertHead(tableName, columns);
      const formatters = columns.map(column => column.format);
      const columnsCount = formatters.length;

      const isMultiRow = this._multiRowInsert && !this._singleRowTables.has(tableName);
      let hasRows = false;
      let statementRows = 0;
      let statementLength = 0;

      for await (const row of this.streamRows(tableName, columns)) {
         if (this.isCancelled) return; // Leaving the loop closes the stream

         if (!hasRows) {
            hasRows = true;
            await this.writeString(this.getBeforeTableData(tableName));
         }

         let tuple = '(';
         for (let i = 0; i < columnsCount; i++) {
            if (i) tuple += ', ';
            tuple += formatters[i](row[i]);
         }
         tuple += ')';

         let sql: string;
         if (!isMultiRow)
            sql = `${insertHead} ${tuple}${this._statementEnd}`;
         else {
            sql = statementRows === 0 ? `${insertHead}\n\t${tuple}` : `,\n\t${tuple}`;
            statementRows++;
            statementLength += sql.length;

            if (statementRows >= maxRows || statementLength >= maxLength) {
               sql += this._statementEnd;
               statementRows = 0;
               statementLength = 0;
            }
         }

         await this.writeString(sql);
      }

      if (statementRows > 0)
         await this.writeString(this._statementEnd);

      if (hasRows)
         await this.writeString(this.getAfterTableData(tableName));
   }

   /** Columns to dump, in the order of the rows returned by streamRows */
   abstract getDataColumns (tableName: string): Promise<DataColumn[]>;

   /** Rows of the table as arrays of values in the order of the columns */
   abstract streamRows (tableName: string, columns: DataColumn[]): AsyncIterable<unknown[]>;

   /** e.g. INSERT INTO "table" ("a", "b") VALUES */
   getInsertHead (tableName: string, columns: DataColumn[]) {
      return `INSERT INTO ${this.quoteName(tableName)} (${columns.map(c => this.quoteName(c.name)).join(', ')}) VALUES`;
   }

   /** SQL written before the INSERT statements of a table with rows */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   getBeforeTableData (_tableName: string) {
      return '';
   }

   /** SQL written after the INSERT statements of a table with rows */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   getAfterTableData (_tableName: string) {
      return '';
   }

   /** Names can have any line break: the rest of the line would be run */
   buildComment (text: string) {
      return text
         .split(LINE_BREAK)
         .map(txt => `${this._commentChar} ${txt}`)
         .join('\n');
   }

   /** Text at the start of the dump. `notes`: other lines about it */
   async getTitle (notes: string[] = []) {
      const serverVersion = await this.getServerVersion();
      return `************************************************************
Antares - SQL Client
Version ${process.env.PACKAGE_VERSION}

https://antares-sql.app/
https://github.com/antares-sql/antares

Host: ${this.host} (${serverVersion})
Database: ${this.schemaName}
Generation time: ${formatDateTime(new Date())}
${notes.map(note => `${note}\n`).join('')}************************************************************`;
   }

   async getSqlHeader () {
      return this.buildComment(await this.getTitle());
   }

   async getFooter () {
      return this.buildComment(`Dump completed on ${formatDateTime(new Date())}`);
   }

   abstract getCreateTable (tableName: string): Promise<string>;

   abstract getDropTable (tableName: string): string;

   async getViews () {
      return '';
   }

   async getTriggers () {
      return '';
   }

   async getSchedulers () {
      return '';
   }

   async getFunctions () {
      return '';
   }

   async getRoutines () {
      return '';
   }
}
