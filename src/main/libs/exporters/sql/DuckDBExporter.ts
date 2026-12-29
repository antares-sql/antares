import type { DuckDBConnection, DuckDBValue } from '@duckdb/node-api';
import * as antares from 'common/interfaces/antares';
import * as exporter from 'common/interfaces/exporter';
import * as path from 'path';

import { DuckDBClient } from '../../clients/DuckDBClient';
import { isSelfReference, TableDefinition } from '../../db/engines/duckdb/DuckDBDdl';
import { valueLiteral } from '../../db/engines/duckdb/DuckDBValues';
import { usesSequence } from '../../db/engines/duckdb/sequenceUse';
import { DataColumn, SqlExporter } from './SqlExporter';

interface DumpObject {
   type: 'macro' | 'view';
   name: string;
   /** Definition, to look for the names of the objects it uses */
   text: string;
   sql: string;
   isWritten?: boolean;
}

/**
 * DuckDB dump. Names are not qualified with the schema, to import it in another one (option includeSchema: the
 * dump creates its schema and uses it).
 * Foreign keys can be created only with their table: the tables they reference come first.
 */
export default class DuckDBExporter extends SqlExporter {
   protected _client: DuckDBClient;
   /** Connection of the dump: a transaction keeps all the reads on the same snapshot */
   private _connection?: DuckDBConnection;
   private readonly _definitions = new Map<string, TableDefinition>();
   /** Macros and views, that can use each other: undefined until the first of them is written */
   private _objects?: DumpObject[];

   constructor (client: DuckDBClient, tables: exporter.TableParams[], options: exporter.ExportOptions) {
      super(tables, options);
      this._client = client;
   }

   get host () {
      return path.basename(this._client._params.databasePath);
   }

   quoteName (name: string) {
      return this._client.dialect.quoteIdentifier(name);
   }

   private _str (value: string) {
      return this._client.dialect.quoteString(value);
   }

   private async _all<T> (sql: string): Promise<T[]> {
      return (await this._connection.runAndReadAll(sql)).getRowObjectsJson() as unknown as T[];
   }

   /** Condition on the objects of the exported schema in the duckdb_*() catalog functions */
   private get _inSchema () {
      return `database_name = ${this._str(this._client.catalog)} AND schema_name = ${this._str(this.schemaName)}`;
   }

   /** Defaults refer to the sequences of the schema with its name */
   private _withoutSchema (expression: string | null | undefined) {
      return expression?.replace(/nextval\('((?:[^']|'')+)'\)/gi, (call, name: string) => {
         const prefix = [`${this.schemaName}.`, `${this.quoteName(this.schemaName)}.`]
            .map(text => text.replaceAll('\'', '\'\''))
            .find(text => name.startsWith(text));
         return prefix ? `nextval('${name.slice(prefix.length)}')` : call;
      });
   }

   async prepare () {
      this._connection = await this._client.getConnection();
      await this._connection.run('BEGIN TRANSACTION');

      for (const { table } of this._tables) {
         const definition = await this._client.getTableDefinition({ schema: this.schemaName, table });
         if (!definition.fields.length) throw this._missingTable(table);
         // Foreign keys are checked before the rows of the same INSERT are in the table
         if (definition.foreigns.some(foreign => isSelfReference(foreign, this.schemaName, table))) this._singleRowTables.add(table);
         this._definitions.set(table, {
            ...definition,
            schema: undefined,
            fields: definition.fields.map(field => ({ ...field, default: this._withoutSchema(field.default) })),
            foreigns: definition.foreigns
               .map(foreign => ({ ...foreign, refSchema: foreign.refSchema === this.schemaName ? undefined : foreign.refSchema }))
               .filter(foreign => foreign.refSchema || this._canReference(table, foreign.refTable))
         });
      }

      this._tables = this._sortTables(this._tables);
   }

   private _sortTables (tables: exporter.TableParams[]): exporter.TableParams[] {
      const sorted = new Set<exporter.TableParams>();
      const visit = (table: exporter.TableParams, parents: string[]) => {
         if (sorted.has(table) || parents.includes(table.table)) return;
         for (const foreign of this._definitions.get(table.table).foreigns) {
            const parent = !foreign.refSchema && tables.find(({ table: name }) => name === foreign.refTable);
            if (parent) visit(parent, [...parents, table.table]);
         }
         sorted.add(table);
      };
      tables.forEach(table => visit(table, []));
      return [...sorted];
   }

   async cleanup () {
      const connection = this._connection;
      this._connection = undefined;
      connection?.closeSync();
   }

   /**
    * Tables dropped in reverse order (a referenced table can't be dropped), then what the tables use.
    * CASCADE is for the triggers of other tables that use the dropped one: tables and views are not dropped by it.
    */
   async getSqlHeader () {
      const statements = [...this._tables]
         .reverse()
         .filter(table => table.includeDropStatement)
         .map(({ table }) => `DROP TABLE IF EXISTS ${this.quoteName(table)} CASCADE;`);

      if (this._tables.some(table => table.includeStructure)) {
         const types = await this._all<{ name: string; labels: string[] }>(
            `SELECT type_name AS name, labels FROM duckdb_types() WHERE ${this._inSchema} AND NOT internal AND logical_type = 'ENUM' ORDER BY type_oid`
         );
         for (const { name, labels } of types)
            statements.push(`CREATE TYPE IF NOT EXISTS ${this.quoteName(name)} AS ENUM (${labels.map(label => this._str(label)).join(', ')});`);

         // Not the ones used only by tables left out of the dump, that would prevent to drop them
         const defaults = await this._all<{ table: string; value: string }>(
            `SELECT table_name AS table, column_default AS value FROM duckdb_columns() WHERE ${this._inSchema} AND NOT internal AND column_default LIKE '%nextval(%'`
         );
         // Their SQL starts them from the next value
         const sequences = await this._all<{ name: string; sql: string; comment: string | null }>(
            `SELECT sequence_name AS name, sql, comment FROM duckdb_sequences() WHERE ${this._inSchema} AND NOT temporary ORDER BY sequence_oid`
         );
         for (const { name, sql, comment } of sequences) {
            const users = defaults.filter(({ value }) => usesSequence(value, name, this.quoteName(name)));
            const isShared = users.some(({ table }) => !this._definitions.has(table));
            if (isShared && users.every(({ table }) => !this._definitions.has(table))) continue;

            // In a copy the user accepted to replace the ones of the destination
            if (this._options.copy || (!isShared && statements.some(statement => statement.startsWith('DROP TABLE'))))
               statements.push(`DROP SEQUENCE IF EXISTS ${this.quoteName(name)};`);
            const options = /\bINCREMENT BY\b.*$/is.exec(sql)?.[0].replace(/[;\s]+$/, '') ?? '';
            statements.push(`CREATE SEQUENCE IF NOT EXISTS ${this.quoteName(name)} ${options};`);
            if (comment) statements.push(`${this._client.ddl.commentSequence(undefined, name, comment)};`);
         }
      }

      if (this._options.includeSchema) {
         const name = this.quoteName(this.targetSchema);
         statements.unshift(`CREATE SCHEMA IF NOT EXISTS ${name};`, `USE ${name};`);
      }

      return [await super.getSqlHeader(), ...statements].join('\n\n').replaceAll(';\n\n', ';\n');
   }

   /** Written in the header */
   getDropTable () {
      return '';
   }

   async getCreateTable (tableName: string) {
      const definition = this._definitions.get(tableName);
      for (const statement of this._client.ddl.createTableExtras(definition))
         this._postTablesSql += `${statement};\n`;

      return `${this._client.ddl.createTableStructure(definition)};`;
   }

   async getDataColumns (tableName: string): Promise<DataColumn[]> {
      return this._definitions.get(tableName).fields
         .filter(field => !field.generated)
         .map(field => ({ name: field.name, format: value => valueLiteral(value as DuckDBValue) }));
   }

   async * streamRows (tableName: string, columns: DataColumn[]): AsyncIterable<unknown[]> {
      const result = await this._connection.stream(
         `SELECT ${columns.map(c => c.select ?? this.quoteName(c.name)).join(', ')} FROM ${this._client.dialect.objectRef(this.schemaName, tableName)}${
            // A row is always after its parent, whatever the settings of the user
            this._singleRowTables.has(tableName) ? ' ORDER BY rowid' : ''}`
      );

      try {
         for await (const rows of result.yieldRows())
            yield * rows;
      }
      finally {
         result.closeSync(); // Not read to the end: it would block the connection
      }
   }

   private async _loadObjects (): Promise<DumpObject[]> {
      const { includes } = this._options;
      return [
         ...(includes.functions ? await this._getMacros() : []),
         ...(includes.views ? await this._getViews() : [])
      ];
   }

   /** Objects of a type not written yet, each one after the macros and the views it uses */
   private async _writeObjects (type: DumpObject['type']) {
      const objects = this._objects ??= await this._loadObjects();
      const uses = ({ text }: DumpObject, { name }: DumpObject) =>
         new RegExp(`(?<!\\w)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'i').test(text);

      let sql = '';
      const write = (object: DumpObject) => {
         if (object.isWritten) return;
         object.isWritten = true;
         objects.filter(other => other !== object && uses(object, other)).forEach(write);
         sql += object.sql;
      };
      objects.filter(object => object.type === type).forEach(write);
      return sql;
   }

   getFunctions () {
      return this._writeObjects('macro');
   }

   getViews () {
      return this._writeObjects('view');
   }

   private async _getMacros (): Promise<DumpObject[]> {
      const { ddl } = this._client;
      return (await this._client.getMacros(this.schemaName)).map(({ name, isTable, comment, sql }) => ({
         type: 'macro',
         name,
         text: sql,
         sql: `${ddl.createMacro({ name, sql }).replace('CREATE MACRO', 'CREATE OR REPLACE MACRO')};\n${comment ? `${ddl.commentMacro({ name, isTable, comment })};\n` : ''}\n`
      }));
   }

   private async _getViews (): Promise<DumpObject[]> {
      const views = await this._all<{ name: string; comment: string | null }>(
         `SELECT view_name AS name, comment FROM duckdb_views() WHERE ${this._inSchema} AND NOT internal AND NOT temporary ORDER BY view_oid`
      );

      const objects: DumpObject[] = [];
      for (const { name, comment } of views) {
         const view = await this._client.getViewInformations({ schema: this.schemaName, view: name });
         let sql = `DROP VIEW IF EXISTS ${this.quoteName(name)};\n${this._client.ddl.createView(view)};\n`;
         if (comment) sql += `${this._client.ddl.commentView(undefined, name, comment)};\n`;
         objects.push({ type: 'view', name, text: view.sql, sql: `${sql}\n` });
      }
      return objects;
   }

   async getTriggers () {
      const exported = this._tables.map(({ table }) => table);
      const triggers: (Pick<antares.CreateTriggerParams, 'name' | 'table' | 'activation' | 'event' | 'sql'>)[] = await this._client.getTriggers(this.schemaName);

      return triggers
         .filter(trigger => exported.includes(trigger.table))
         .map(trigger => `${this._client.ddl.createTrigger(trigger)};\n`)
         .join('');
   }
}
