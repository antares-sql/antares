import dataTypes from 'common/data-types/sqlite';
import * as antares from 'common/interfaces/antares';

import { DdlGenerator, groupForeigns } from '../../core/DdlGenerator';
import { SQLiteDialect } from './SQLiteDialect';

/**
 * Builds DDL statements. Pure: returns SQL, never executes it.
 */
export class SQLiteDdl extends DdlGenerator {
   private readonly _dialect = new SQLiteDialect();

   constructor () {
      super(dataTypes);
   }

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _ref (schema: string, name: string) {
      return `${this._q(schema)}.${this._q(name)}`;
   }

   createTable (params: antares.CreateTableParams): string {
      const {
         schema,
         fields,
         foreigns,
         indexes,
         options
      } = params;
      const newColumns: string[] = [];
      const newIndexes: string[] = [];
      const manageIndexes: string[] = [];
      const newForeigns: string[] = [];

      let sql = `CREATE TABLE ${this._ref(schema, options.name)}`;

      // AUTOINCREMENT exists only as a column constraint of a single INTEGER PRIMARY KEY
      const primary = indexes.find(index => index.type === 'PRIMARY');
      const autoIncrementField = fields.find(field => field.autoIncrement);
      if (autoIncrementField) {
         const isRowId = autoIncrementField.type.toUpperCase() === 'INTEGER' &&
            primary?.fields.length === 1 &&
            primary.fields[0] === autoIncrementField.name;

         if (!isRowId)
            throw new Error(`AUTOINCREMENT is only allowed on an INTEGER PRIMARY KEY (column "${autoIncrementField.name}")`);
      }

      // ADD FIELDS
      fields.forEach(field => {
         const typeInfo = this.getTypeInfo(field.type);
         const length = typeInfo?.length && !field.autoIncrement // AUTOINCREMENT needs exactly "INTEGER"
            ? field.enumValues ||
              field.numLength ||
              field.numPrecision ||
              field.charLength ||
              field.datePrecision
            : false;

         if (field.generated) {
            newColumns.push([
               `${this._q(field.name)} ${field.type.toUpperCase()}${length ? `(${length})` : ''}`,
               `GENERATED ALWAYS AS (${field.generated}) ${field.generatedStorage === 'STORED' ? 'STORED' : 'VIRTUAL'}`,
               field.nullable ? '' : 'NOT NULL'
            ].filter(Boolean).join(' '));
            return;
         }

         newColumns.push(`${this._q(field.name)}
            ${field.type.toUpperCase()}${length ? `(${length})` : ''}
            ${field.unsigned ? 'UNSIGNED' : ''} 
            ${field.nullable ? 'NULL' : 'NOT NULL'}
            ${field.autoIncrement ? 'PRIMARY KEY AUTOINCREMENT' : ''}
            ${field.default !== null ? `DEFAULT ${field.default || '\'\''}` : ''}
            ${field.onUpdate ? `ON UPDATE ${field.onUpdate}` : ''}`);
      });

      // ADD INDEX
      indexes.forEach(index => {
         const fields = index.fields.map(field => this._q(field)).join(',');
         const type = index.type;

         if (type === 'PRIMARY') {
            if (!autoIncrementField) // Otherwise declared on the column
               newIndexes.push(`PRIMARY KEY (${fields})`);
         }
         else
            manageIndexes.push(`CREATE ${type === 'UNIQUE' ? type : ''} INDEX ${this._ref(schema, index.name)} ON ${this._q(options.name)} (${fields})${index.where ? ` WHERE ${index.where}` : ''}`);
      });

      // ADD FOREIGN KEYS
      groupForeigns(foreigns).forEach(group => {
         const [foreign] = group;
         newForeigns.push(`CONSTRAINT ${this._q(String(foreign.constraintName))} ${this._foreignColumns(group, name => this._q(name), this._q(foreign.refTable))} ON UPDATE ${foreign.onUpdate} ON DELETE ${foreign.onDelete}`);
      });

      sql = `${sql} (${[...newColumns, ...newIndexes, ...newForeigns].join(', ')})`;
      if (manageIndexes.length) sql = `${sql}; ${manageIndexes.join(';')}`;

      return sql;
   }

   duplicateTable (params: { schema: string; table: string }): string {
      const sql = `CREATE TABLE ${this._ref(params.schema, `${params.table}_copy`)} AS SELECT * FROM ${this._ref(params.schema, params.table)}`;
      return sql;
   }

   truncateTable (params: { schema: string; table: string }): string {
      const sql = `DELETE FROM ${this._ref(params.schema, params.table)}`;
      return sql;
   }

   renameTable (params: { schema: string; table: string; name: string }): string {
      const sql = `ALTER TABLE ${this._ref(params.schema, params.table)} RENAME TO ${this._q(params.name)}`;
      return sql;
   }

   dropTable (params: { schema: string; table: string }): string {
      const sql = `DROP TABLE ${this._ref(params.schema, params.table)}`;
      return sql;
   }

   dropView (params: { schema: string; view: string }): string {
      const sql = `DROP VIEW ${this._ref(params.schema, params.view)}`;
      return sql;
   }

   createView (params: antares.CreateViewParams): string {
      const sql = `CREATE VIEW ${this._ref(params.schema, params.name)} AS ${params.sql}`;
      return sql;
   }

   dropTrigger (params: { schema: string; trigger: string }): string {
      const sql = `DROP TRIGGER ${this._ref(params.schema, params.trigger)}`;
      return sql;
   }

   createTrigger (params: antares.CreateTriggerParams): string {
      const sql = `CREATE ${params.definer ? `DEFINER=${params.definer} ` : ''}TRIGGER ${this._ref(params.schema, params.name)} ${params.activation} ${params.event} ON ${this._q(params.table)} FOR EACH ROW ${params.sql}`;
      return sql;
   }
}
