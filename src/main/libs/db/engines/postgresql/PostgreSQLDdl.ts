import dataTypes from 'common/data-types/postgresql';
import * as antares from 'common/interfaces/antares';
import { isVersionInRange } from 'common/libs/versionUtils';

import { DdlGenerator, droppedForeigns, groupForeigns } from '../../core/DdlGenerator';
import { PostgreSQLDialect } from './PostgreSQLDialect';
import { PgRoutineRow, RoutineChange } from './routineText';

/* eslint-disable camelcase */
/** What a routine has besides its text */
export interface PgRoutineDetails {
   /** Only if it's not the user */
   owner: string | null;
   has_grants: boolean;
   /** One on each line, with the option to grant it */
   grants: string | null;
}
/* eslint-enable camelcase */

export interface PgRoutineAlteration {
   kind: 'f' | 'p';
   routine: antares.AlterRoutineParams | antares.AlterFunctionParams;
   original: PgRoutineRow;
   change: RoutineChange;
   /** Only if the routine has to be dropped */
   details: PgRoutineDetails | null;
}

/**
 * Builds DDL statements. Pure: returns SQL, never executes it.
 */
export class PostgreSQLDdl extends DdlGenerator {
   private readonly _dialect = new PostgreSQLDialect();

   constructor () {
      super(dataTypes);
   }

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   /**
    * Types of the catalog are keywords, written in upper case. The others (enums, domains, extension types...)
    * are identifiers, possibly quoted or schema-qualified: they are kept as they are.
    */
   private _typeSql (type: string, lowerCase = false): string {
      const isCatalogType = this._dataTypes.some(group => group.types.some(_type => _type.name === type.toUpperCase()));
      if (!isCatalogType) return type;
      return lowerCase ? type.toLowerCase() : type.toUpperCase();
   }

   /**
    * A unique index with a WHERE clause can't be a constraint:
    * it's created with CREATE UNIQUE INDEX and dropped with DROP INDEX.
    */
   private _isConstraint (type: string, where?: string): boolean {
      return type === 'PRIMARY' || (type === 'UNIQUE' && !where);
   }

   /** Definition of a generated column: `"name" type GENERATED ALWAYS AS (expression) STORED` */
   private _generatedColumn (field: antares.TableField): string {
      const typeInfo = this.getTypeInfo(field.type);
      const length = typeInfo.length ? field.numLength || field.charLength || field.datePrecision : false;
      const storage = field.generatedStorage === 'VIRTUAL' ? 'VIRTUAL' : 'STORED';

      return [
         `${this._q(field.name)} ${this._typeSql(field.type)}${length ? `(${length}${field.numScale ? `,${field.numScale}` : ''})` : ''}${field.isArray ? '[]' : ''}`,
         `GENERATED ALWAYS AS (${field.generated}) ${storage}`,
         field.nullable ? '' : 'NOT NULL'
      ].filter(Boolean).join(' ');
   }

   /**
    * How a change of the generation of a column is applied:
    * `expression` SET EXPRESSION (PostgreSQL 17), `drop` DROP EXPRESSION (13), `rebuild` drop and add the column.
    */
   private _generationChange (change: antares.TableField): 'none' | 'expression' | 'drop' | 'rebuild' {
      const { generated: orgGenerated, storage: orgStorage } = this.originalGeneration(change);

      if (!orgGenerated && !change.generated) return 'none';
      if (!orgGenerated) return 'rebuild';
      if (!change.generated) {
         if (isVersionInRange(this.serverVersion, { minVersion: '13' })) return 'drop';
         throw new Error('PostgreSQL 12 can not turn a generated column into a regular one: drop it and add a new column');
      }
      if ((orgStorage || 'STORED') !== (change.generatedStorage || 'STORED')) return 'rebuild';
      if (orgGenerated === change.generated) return 'none';
      return isVersionInRange(this.serverVersion, { minVersion: '17' }) ? 'expression' : 'rebuild';
   }

   private _createIndex (schema: string, table: string, index: antares.TableIndex, fields: string): string {
      const where = index.where ? ` WHERE ${index.where}` : '';
      return `CREATE ${index.type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX ${this._q(index.name)} ON ${this._q(schema)}.${this._q(table)} (${fields})${where}`;
   }

   createDatabase (params: { name: string }): string {
      return `CREATE DATABASE ${this._q(params.name)}`;
   }

   createSchema (params: {name: string}): string {
      return `CREATE SCHEMA ${this._q(params.name)}`;
   }

   dropSchema (params: { database: string }): string {
      return `DROP SCHEMA ${this._q(params.database)} CASCADE`;
   }

   createTable (params: antares.CreateTableParams): string {
      const {
         schema,
         fields,
         foreigns,
         indexes,
         checks = [],
         options
      } = params;
      const newColumns: string[] = [];
      const newIndexes: string[] = [];
      const manageIndexes: string[] = [];
      const newForeigns: string[] = [];
      const modifyComment: string[] = [];

      let sql = `CREATE TABLE ${this._q(schema)}.${this._q(options.name)}`;

      // ADD FIELDS
      fields.forEach(field => {
         const typeInfo = this.getTypeInfo(field.type);
         const length = typeInfo.length ? field.enumValues || field.numLength || field.charLength || field.datePrecision : false;

         if (field.generated)
            newColumns.push(this._generatedColumn(field));
         else {
            newColumns.push(`${this._q(field.name)}
            ${this._typeSql(field.type)}${length ? `(${length}${field.numScale !== null ? `,${field.numScale}` : ''})` : ''} 
            ${field.unsigned ? 'UNSIGNED' : ''} 
            ${field.zerofill ? 'ZEROFILL' : ''}
            ${field.nullable ? 'NULL' : 'NOT NULL'}
            ${field.default !== null ? `DEFAULT ${field.default || '\'\''}` : ''}
            ${field.onUpdate ? `ON UPDATE ${field.onUpdate}` : ''}`);
         }
         if (field.comment != null)
            modifyComment.push(`COMMENT ON COLUMN ${this._q(schema)}.${this._q(options.name)}.${this._q(field.name)} IS ${this._str(field.comment)}`);
      });

      // ADD INDEX
      indexes.forEach(index => {
         const fields = index.fields.map(field => this._q(field)).join(',');
         const type = index.type;

         if (type === 'PRIMARY')
            newIndexes.push(`PRIMARY KEY (${fields})`);
         else if (this._isConstraint(type, index.where))
            newIndexes.push(`CONSTRAINT ${this._q(index.name)} UNIQUE (${fields})`);
         else
            manageIndexes.push(this._createIndex(schema, options.name, index, fields));
      });

      // ADD FOREIGN KEYS
      groupForeigns(foreigns).forEach(group => {
         newForeigns.push(this._foreignSql(schema, group));
      });

      // ADD CHECKS
      const newChecks = checks
         .filter(check => check.clause.trim())
         .map(check => `${check.name ? `CONSTRAINT ${this._q(check.name)} ` : ''}CHECK (${check.clause})`);

      sql = `${sql} (${[...newColumns, ...newIndexes, ...newForeigns, ...newChecks].join(', ')}); `;
      if (manageIndexes.length) sql = `${sql} ${manageIndexes.join(';')}; `;
      // TABLE COMMENT
      if (options.comment != null) sql = `${sql} COMMENT ON TABLE ${this._q(schema)}.${this._q(options.name)} IS ${this._str(options.comment)}; `;
      // FIELDS COMMENT
      if (modifyComment.length) sql = `${sql} ${modifyComment.join(';')}; `;

      return sql;
   }

   /** `group`: one item per column of the key */
   private _foreignSql (schema: string, group: antares.TableForeign[]): string {
      const [{ constraintName, refSchema, refTable, onUpdate, onDelete }] = group;
      const ref = `${this._q(refSchema || schema)}.${this._q(refTable)}`;
      return `CONSTRAINT ${this._q(constraintName)} ${this._foreignColumns(group, name => this._q(name), ref)} ON UPDATE ${onUpdate} ON DELETE ${onDelete}`;
   }

   alterTable (params: antares.AlterTableParams): string {
      const {
         table,
         schema,
         additions,
         deletions,
         changes,
         indexChanges,
         foreignChanges,
         options
      } = params;

      let sql = '';
      const alterColumns: string[] = [];
      const renameColumns: string[] = [];
      const createSequences: string[] = [];
      const manageIndexes: string[] = [];
      const modifyComment: string[] = [];

      // ADD FIELDS
      additions.forEach(addition => {
         const typeInfo = this.getTypeInfo(addition.type);
         const length = typeInfo.length ? addition.numLength || addition.charLength || addition.datePrecision : false;

         if (addition.generated)
            alterColumns.push(`ADD COLUMN ${this._generatedColumn(addition)}`);
         else {
            alterColumns.push(`ADD COLUMN ${this._q(addition.name)}
            ${this._typeSql(addition.type)}${length ? `(${length}${addition.numScale !== null ? `,${addition.numScale}` : ''})` : ''}${addition.isArray ? '[]' : ''} 
            ${addition.unsigned ? 'UNSIGNED' : ''} 
            ${addition.zerofill ? 'ZEROFILL' : ''}
            ${addition.nullable ? 'NULL' : 'NOT NULL'}
            ${addition.default !== null ? `DEFAULT ${addition.default || '\'\''}` : ''}
            ${addition.onUpdate ? `ON UPDATE ${addition.onUpdate}` : ''}`);
         }
         if (addition.comment != null)
            modifyComment.push(`COMMENT ON COLUMN ${this._q(schema)}.${this._q(table)}.${this._q(addition.name)} IS ${this._str(addition.comment)}`);
      });

      // ADD INDEX
      indexChanges.additions.forEach(addition => {
         const fields = addition.fields.map(field => `${this._q(field)}`).join(',');
         const type = addition.type;

         if (type === 'PRIMARY')
            alterColumns.push(`ADD PRIMARY KEY (${fields})`);
         else if (this._isConstraint(type, addition.where))
            alterColumns.push(`ADD CONSTRAINT ${this._q(addition.name)} UNIQUE (${fields})`);
         else
            manageIndexes.push(this._createIndex(schema, table, addition, fields));
      });

      // ADD FOREIGN KEYS
      groupForeigns(foreignChanges.additions).forEach(group => {
         alterColumns.push(`ADD ${this._foreignSql(schema, group)}`);
      });

      // CHANGE FIELDS
      changes.forEach(change => {
         const typeInfo = this.getTypeInfo(change.type);
         const length = typeInfo.length ? change.numLength || change.charLength || change.datePrecision : false;
         const generation = this._generationChange(change);

         // A column whose generation can not be altered is replaced (its values are computed)
         if (generation === 'rebuild') {
            alterColumns.push(`DROP COLUMN ${this._q(change.orgName)}`);
            alterColumns.push(`ADD COLUMN ${this._generatedColumn(change)}`);
            if (change.comment != null)
               modifyComment.push(`COMMENT ON COLUMN ${this._q(schema)}.${this._q(table)}.${this._q(change.name)} IS ${this._str(change.comment)}`);
            return;
         }
         if (generation === 'expression')
            alterColumns.push(`ALTER COLUMN ${this._q(change.name)} SET EXPRESSION AS (${change.generated})`);
         else if (generation === 'drop')
            alterColumns.push(`ALTER COLUMN ${this._q(change.name)} DROP EXPRESSION`);

         let localType;

         switch (change.type) {
            case 'SERIAL':
               localType = 'integer';
               break;
            case 'SMALLSERIAL':
               localType = 'smallint';
               break;
            case 'BIGSERIAL':
               localType = 'bigint';
               break;
            default:
               localType = this._typeSql(change.type, true);
         }

         // Generated columns: no USING (their values are computed again) and no default
         const using = change.generated ? '' : ` USING ${this._q(change.name)}::${localType}`;
         alterColumns.push(`ALTER COLUMN ${this._q(change.name)} TYPE ${localType}${length ? `(${length}${change.numScale ? `,${change.numScale}` : ''})` : ''}${change.isArray ? '[]' : ''}${using}`);
         alterColumns.push(`ALTER COLUMN ${this._q(change.name)} ${change.nullable ? 'DROP NOT NULL' : 'SET NOT NULL'}`);
         if (!change.generated)
            alterColumns.push(`ALTER COLUMN ${this._q(change.name)} ${change.default !== null ? `SET DEFAULT ${change.default || '\'\''}` : 'DROP DEFAULT'}`);

         if (['SERIAL', 'SMALLSERIAL', 'BIGSERIAL'].includes(change.type)) {
            const sequenceName = `${table}_${change.name}_seq`.replace(' ', '_');
            createSequences.push(`CREATE SEQUENCE IF NOT EXISTS ${this._q(sequenceName)} OWNED BY ${this._q(table)}.${this._q(change.name)}`);
            alterColumns.push(`ALTER COLUMN ${this._q(change.name)} SET DEFAULT nextval(${this._str(this._q(sequenceName))})`);
         }

         if (change.orgName !== change.name)
            renameColumns.push(`ALTER TABLE ${this._q(schema)}.${this._q(table)} RENAME COLUMN ${this._q(change.orgName)} TO ${this._q(change.name)}`);
         if (change.comment != null)
            modifyComment.push(`COMMENT ON COLUMN ${this._q(schema)}.${this._q(table)}.${this._q(change.name)} IS ${this._str(change.comment)}`);
      });

      // CHANGE INDEX
      indexChanges.changes.forEach(change => {
         const fields = change.fields.map(field => `${this._q(field)}`).join(',');
         const type = change.type;
         const isConstraint = this._isConstraint(type, change.where);

         if (this._isConstraint(change.oldType, change.oldWhere)) {
            // The index statements run before ALTER TABLE: a constraint replaced by an index is dropped first
            if (isConstraint)
               alterColumns.push(`DROP CONSTRAINT ${this._q(change.oldName)}`);
            else
               manageIndexes.push(`ALTER TABLE ${this._q(schema)}.${this._q(table)} DROP CONSTRAINT ${this._q(change.oldName)}`);
         }
         else
            manageIndexes.push(`DROP INDEX ${this._q(change.oldName)}`);

         if (type === 'PRIMARY')
            alterColumns.push(`ADD PRIMARY KEY (${fields})`);
         else if (isConstraint)
            alterColumns.push(`ADD CONSTRAINT ${this._q(change.name)} UNIQUE (${fields})`);
         else
            manageIndexes.push(this._createIndex(schema, table, change, fields));
      });

      // CHANGE FOREIGN KEYS
      droppedForeigns(foreignChanges.changes).forEach(name => {
         alterColumns.push(`DROP CONSTRAINT ${this._q(name)}`);
      });
      groupForeigns(foreignChanges.changes).forEach(group => {
         alterColumns.push(`ADD ${this._foreignSql(schema, group)}`);
      });

      // DROP FIELDS
      deletions.forEach(deletion => {
         alterColumns.push(`DROP COLUMN ${this._q(deletion.name)}`);
      });

      // DROP INDEX
      indexChanges.deletions.forEach(deletion => {
         if (this._isConstraint(deletion.type, deletion.where))
            alterColumns.push(`DROP CONSTRAINT ${this._q(deletion.name)}`);
         else
            manageIndexes.push(`DROP INDEX ${this._q(deletion.name)}`);
      });

      // DROP FOREIGN KEYS
      droppedForeigns(foreignChanges.deletions).forEach(name => {
         alterColumns.push(`DROP CONSTRAINT ${this._q(name)}`);
      });

      if (alterColumns.length) sql += `ALTER TABLE ${this._q(schema)}.${this._q(table)} ${alterColumns.join(', ')}; `;
      if (createSequences.length) sql = `${createSequences.join(';')}; ${sql}`;
      if (manageIndexes.length) sql = `${manageIndexes.join(';')}; ${sql}`;
      // TABLE COMMENT
      if (options.comment != null) sql = `${sql} COMMENT ON TABLE ${this._q(schema)}.${this._q(table)} IS ${this._str(options.comment)}; `;
      // FIELDS COMMENT
      if (modifyComment.length) sql = `${sql} ${modifyComment.join(';')}; `;
      if (options.name) sql += `ALTER TABLE ${this._q(schema)}.${this._q(table)} RENAME TO ${this._q(options.name)}; `;
      // RENAME
      if (renameColumns.length) sql = `${renameColumns.join(';')}; ${sql}`;

      return sql;
   }

   duplicateTable (params: { schema: string; table: string }): string {
      const sql = `CREATE TABLE ${this._q(params.schema)}.${this._q(`${params.table}_copy`)} (LIKE ${this._q(params.schema)}.${this._q(params.table)} INCLUDING ALL)`;
      return sql;
   }

   truncateTable (params: { schema: string; table: string }): string {
      const sql = `TRUNCATE TABLE ${this._q(params.schema)}.${this._q(params.table)}`;
      return sql;
   }

   dropTable (params: { schema: string; table: string }): string {
      const sql = `DROP TABLE ${this._q(params.schema)}.${this._q(params.table)}`;
      return sql;
   }

   dropView (params: { schema: string; view: string }): string {
      const sql = `DROP VIEW ${this._q(params.schema)}.${this._q(params.view)}`;
      return sql;
   }

   dropMaterializedView (params: { schema: string; view: string }): string {
      const sql = `DROP MATERIALIZED VIEW ${this._q(params.schema)}.${this._q(params.view)}`;
      return sql;
   }

   alterView ({ view }: { view: antares.AlterViewParams }): string {
      let sql = `CREATE OR REPLACE VIEW ${this._q(view.schema)}.${this._q(view.oldName)} AS ${view.sql}`;

      if (view.name !== view.oldName)
         sql += `; ALTER VIEW ${this._q(view.schema)}.${this._q(view.oldName)} RENAME TO ${this._q(view.name)}`;

      return sql;
   }

   createView (params: antares.CreateViewParams): string {
      const sql = `CREATE VIEW ${this._q(params.schema)}.${this._q(params.name)} AS ${params.sql}`;
      return sql;
   }

   createMaterializedView (params: antares.CreateViewParams): string {
      const sql = `CREATE MATERIALIZED VIEW ${this._q(params.schema)}.${this._q(params.name)} AS ${params.sql}`;
      return sql;
   }

   dropTrigger (params: { schema: string; trigger: string }): string {
      const triggerParts = params.trigger.split('.');
      const sql = `DROP TRIGGER ${this._q(triggerParts[1])} ON ${this._q(params.schema)}.${this._q(triggerParts[0])}`;
      return sql;
   }

   createTrigger (params: antares.CreateTriggerParams): string {
      const eventsString = Array.isArray(params.event) ? params.event.join(' OR ') : params.event;
      const sql = `CREATE TRIGGER ${this._q(params.name)} ${params.activation} ${eventsString} ON ${this._q(params.schema)}.${this._q(params.table)} FOR EACH ROW ${params.sql}`;
      return sql;
   }

   enableTrigger ({ schema, trigger }: { schema: string; trigger: string }): string {
      const [table, triggerName] = trigger.split('.');
      const sql = `ALTER TABLE ${this._q(schema)}.${this._q(table)} ENABLE TRIGGER ${this._q(triggerName)}`;
      return sql;
   }

   disableTrigger ({ schema, trigger }: { schema: string; trigger: string }): string {
      const [table, triggerName] = trigger.split('.');
      const sql = `ALTER TABLE ${this._q(schema)}.${this._q(table)} DISABLE TRIGGER ${this._q(triggerName)}`;
      return sql;
   }

   dropRoutine (params: { schema: string; routine: string }): string {
      const sql = `DROP PROCEDURE ${this._q(params.schema)}.${this._q(params.routine)}`;
      return sql;
   }

   private _parameterSql ({ context, name, type, default: defaultValue }: antares.FunctionParam): string {
      // An OUT parameter can't have a default value
      const defaultSql = defaultValue?.trim() && context !== 'OUT' ? ` DEFAULT ${defaultValue.trim()}` : '';
      return `${context} ${name || ''} ${type}${defaultSql}`;
   }

   private _newComment (type: 'FUNCTION' | 'PROCEDURE', { schema, name, comment, parameters = [] }: antares.CreateRoutineParams | antares.CreateFunctionParams) {
      if (!comment) return '';
      return `;\nCOMMENT ON ${type} ${this._q(schema)}.${this._q(name)}(${parameters.map(({ context, type }) => `${context} ${type}`).join(', ')}) IS ${this._str(comment)}`;
   }

   createRoutine (routine: antares.CreateRoutineParams): string {
      const parameters = 'parameters' in routine
         ? routine.parameters.reduce((acc, curr) => {
            acc.push(this._parameterSql(curr));
            return acc;
         }, []).join(',')
         : '';

      const sql = `CREATE PROCEDURE ${this._q(routine.schema)}.${this._q(routine.name)}(${parameters})
         LANGUAGE ${routine.language}
         SECURITY ${routine.security}
         AS ${routine.sql}`;

      return sql + this._newComment('PROCEDURE', routine);
   }

   dropFunction (params: { schema: string; func: string }): string {
      const sql = `DROP FUNCTION ${this._q(params.schema)}.${this._q(params.func)}`;
      return sql;
   }

   createFunction (func: antares.CreateFunctionParams): string {
      const parameters = 'parameters' in func
         ? func.parameters.reduce((acc, curr) => {
            acc.push(this._parameterSql(curr));
            return acc;
         }, []).join(',')
         : '';

      const body = func.returns ? func.sql : '$function$\n$function$';

      const sql = `CREATE FUNCTION ${this._q(func.schema)}.${this._q(func.name)} (${parameters})
         RETURNS ${func.returns || 'void'}
         LANGUAGE ${func.language}
         SECURITY ${func.security}
         AS ${body}`;

      return sql + this._newComment('FUNCTION', func);
   }

   /** Script that saves a routine. The ones that can't be replaced are dropped: what isn't in their text is written again */
   alterRoutine ({ kind, routine, original, change, details }: PgRoutineAlteration): string {
      const type = kind === 'p' ? 'PROCEDURE' : 'FUNCTION';
      const old = `${original.qualified}(${original.signature})`;
      const oldComment = original.comment ?? '';
      const newComment = routine.comment ?? oldComment;
      if (change.isReplaced) {
         // Before the new name
         const comments = newComment === oldComment ? [] : [`COMMENT ON ${type} ${old} IS ${newComment ? this._str(newComment) : 'NULL'}`];
         const rename = routine.oldName && routine.oldName !== routine.name ? [`ALTER ${type} ${old} RENAME TO ${this._q(routine.name)}`] : [];
         return [change.create, ...comments, ...rename].join(';\n');
      }
      const { owner, has_grants: hasGrants, grants } = details;
      return [
         `DROP ${type} ${old}`,
         change.create,
         ...(newComment ? [`COMMENT ON ${type} ${change.created} IS ${this._str(newComment)}`] : []),
         ...(hasGrants ? [`REVOKE ALL ON ${type} ${change.created} FROM PUBLIC`] : []),
         ...(grants?.split('\n') ?? []).map(grantee => `GRANT EXECUTE ON ${type} ${change.created} TO ${grantee}`),
         ...(owner === null ? [] : [`ALTER ${type} ${change.created} OWNER TO ${owner}`])
      ].join(';\n');
   }

   createTriggerFunction (func: antares.CreateFunctionParams): string {
      const body = func.returns ? func.sql : '$function$\r\nBEGIN\r\n\r\nEND\r\n$function$';

      const sql = `CREATE FUNCTION ${this._q(func.schema)}.${this._q(func.name)} ()
         RETURNS TRIGGER
         LANGUAGE ${func.language}
         AS ${body}`;

      return sql + this._newComment('FUNCTION', { ...func, parameters: [] });
   }

   killProcess (id: number): string {
      return `SELECT pg_terminate_backend(${id})`;
   }
}
