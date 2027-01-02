import dataTypes from 'common/data-types/firebird';
import * as antares from 'common/interfaces/antares';

import { DdlGenerator, droppedForeigns, groupForeigns } from '../../core/DdlGenerator';
import { FirebirdDialect } from './FirebirdDialect';

/** Types with a name of the app. The binary ones are texts with the character set of the bytes: BINARY and VARBINARY exist only since 4.0 */
const SQL_TYPES: Record<string, [name: string, attributes: string]> = {
   'CHAR-BINARY': ['CHAR', ' CHARACTER SET OCTETS'],
   'BLOB-TEXT': ['BLOB', ' SUB_TYPE TEXT'],
   VARBINARY: ['VARCHAR', ' CHARACTER SET OCTETS']
};

/**
 * Builds DDL statements. Pure: returns SQL, never executes it.
 */
export class FirebirdDdl extends DdlGenerator {
   private readonly _dialect = new FirebirdDialect();

   constructor () {
      super(dataTypes);
   }

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _type (type: string, size = '') {
      const [name, attributes] = SQL_TYPES[type.toUpperCase()] ?? [type.toUpperCase(), ''];
      return `${name}${size}${attributes}`;
   }

   createTable (params: antares.CreateTableParams): string {
      const {
         fields,
         foreigns,
         indexes,
         options
      } = params;
      const newColumns: string[] = [];
      const newIndexes: string[] = [];
      const newForeigns: string[] = [];

      let sql = `CREATE ${options.temporary ? 'GLOBAL TEMPORARY ' : ''}TABLE ${this._q(options.name)}`;

      // ADD FIELDS
      fields.forEach(field => {
         const typeInfo = this.getTypeInfo(field.type);
         const length = typeInfo?.length ? field.enumValues || field.numLength || field.charLength || field.datePrecision : false;

         if (field.generated) {
            newColumns.push(this._computedColumn(field));
            return;
         }

         newColumns.push(`${this._q(field.name)}
            ${this._type(field.type, length ? `(${length})` : '')}
            ${field.default !== null ? `DEFAULT ${field.default || '\'\''}` : ''}
            ${field.nullable ? '' : 'NOT NULL'}`);
      });

      // ADD INDEX
      const plainIndexes: string[] = [];
      indexes.forEach(index => {
         if (this.isPlainIndex(index))
            plainIndexes.push(this.createIndex(options.name, index));
         else
            newIndexes.push(this.indexConstraint(index));
      });

      // ADD FOREIGN KEYS
      groupForeigns(foreigns).forEach(group => {
         const [foreign] = group;
         newForeigns.push(`
            ADD CONSTRAINT ${this._q(foreign.constraintName)} 
            ${this._foreignColumns(group, name => this._q(name), this._q(foreign.refTable))} 
            ${foreign.onUpdate !== 'RESTRICT' ? `ON UPDATE ${foreign.onUpdate}` : ''}
            ${foreign.onDelete !== 'RESTRICT' ? `ON DELETE ${foreign.onDelete}` : ''}
         `);
      });

      sql = `${sql} (${[...newColumns, ...newIndexes].join(', ')})${options.temporary ? ` ON COMMIT ${options.temporary}` : ''}`;

      if (plainIndexes.length)
         sql = `${sql}; ${plainIndexes.join('; ')}`;

      if (newForeigns.length)
         sql = `${sql}; ALTER TABLE ${this._q(options.name)} ${newForeigns.join(',')}`;

      return sql;
   }

   /**
    * @param constraintIndexes names of the existing indexes that belong to a constraint: a UNIQUE index in it is
    * dropped with DROP CONSTRAINT, otherwise (CREATE UNIQUE INDEX) with DROP INDEX. Without it UNIQUE means constraint.
    */
   alterTable (params: antares.AlterTableParams, constraintIndexes?: Set<string>): string {
      const {
         table,
         additions,
         deletions,
         changes,
         indexChanges,
         foreignChanges
      } = params;

      let sql = `ALTER TABLE ${this._q(table)} `;
      const alterColumns: string[] = [];
      const newForeigns: string[] = [];
      const dropPlainIndexes: string[] = [];
      const createPlainIndexes: string[] = [];
      // PRIMARY is always a constraint and INDEX never; UNIQUE can be both
      const isConstraint = (name: string, type: string) => type === 'UNIQUE' && constraintIndexes
         ? constraintIndexes.has(name)
         : type !== 'INDEX';

      // OPTIONS
      // if ('comment' in options) alterColumns.push(`COMMENT='${options.comment}'`);
      // if ('engine' in options) alterColumns.push(`ENGINE=${options.engine}`);
      // if ('autoIncrement' in options) alterColumns.push(`AUTO_INCREMENT=${+options.autoIncrement}`);
      // if ('collation' in options) alterColumns.push(`COLLATE='${options.collation}'`);

      // ADD FIELDS
      additions.forEach(addition => {
         const typeInfo = this.getTypeInfo(addition.type);
         const length = typeInfo.length ? addition.enumValues || addition.numLength || addition.charLength || addition.datePrecision : false;

         if (addition.generated) {
            alterColumns.push(`ADD ${this._computedColumn(addition)}`);
            return;
         }

         alterColumns.push(`ADD ${this._q(addition.name)}
            ${this._type(addition.type, length ? `(${length})` : '')} 
            ${addition.default !== null ? `DEFAULT ${addition.default || '\'\''}` : ''}
            ${addition.nullable ? '' : 'NOT NULL'}`);
      });

      // ADD INDEX
      indexChanges.additions.forEach(addition => {
         if (this.isPlainIndex(addition))
            createPlainIndexes.push(this.createIndex(table, addition));
         else
            alterColumns.push(`ADD ${this.indexConstraint(addition)}`);
      });

      // ADD FOREIGN KEYS
      groupForeigns(foreignChanges.additions).forEach(group => {
         const [foreign] = group;
         newForeigns.push(`
            ADD CONSTRAINT ${this._q(foreign.constraintName)} 
            ${this._foreignColumns(group, name => this._q(name), this._q(foreign.refTable))} 
            ${foreign.onUpdate !== 'RESTRICT' ? `ON UPDATE ${foreign.onUpdate}` : ''}
            ${foreign.onDelete !== 'RESTRICT' ? `ON DELETE ${foreign.onDelete}` : ''}
         `);
      });

      // CHANGE FIELDS
      changes.forEach(change => {
         const typeInfo = this.getTypeInfo(change.type);
         const length = typeInfo.length ? change.enumValues || change.numLength || change.charLength || change.datePrecision : false;
         const orgGenerated = this.originalGeneration(change).generated;

         if (!!orgGenerated !== !!change.generated) {
            // A regular column can not become computed (nor the opposite): a computed one is added in its place
            if (!change.generated)
               throw new Error(`Firebird can't turn the computed column "${change.name}" into a regular one: create a new column instead`);
            alterColumns.push(`DROP ${this._q(change.orgName)}`);
            alterColumns.push(`ADD ${this._computedColumn(change)}`);
            return;
         }

         if (change.orgName !== change.name)
            alterColumns.push(`ALTER COLUMN ${this._q(change.orgName)} TO ${this._q(change.name)}`);

         if (change.generated) {
            alterColumns.push(`ALTER COLUMN ${this._q(change.name)} TYPE ${this._type(change.type, length ? `(${length}${change.numScale ? `,${change.numScale}` : ''})` : '')} COMPUTED BY (${change.generated})`);
            return;
         }

         alterColumns.push(`ALTER COLUMN ${this._q(change.name)} TYPE ${this._type(change.type, length ? `(${length}${change.numScale ? `,${change.numScale}` : ''})` : '')}`);

         if (change.default !== null)
            alterColumns.push(`ALTER COLUMN ${this._q(change.name)} SET DEFAULT ${change.default || '\'\''}`);

         alterColumns.push(`ALTER COLUMN ${this._q(change.name)} ${!change.nullable ? 'SET ' : 'DROP '} NOT NULL`);
         // TODO: position
      });

      // CHANGE INDEX
      indexChanges.changes.forEach(change => {
         if (isConstraint(change.oldName, change.oldType))
            alterColumns.push(`DROP CONSTRAINT ${this._q(change.oldName)}`);
         else
            dropPlainIndexes.push(`DROP INDEX ${this._q(change.oldName)}`);

         if (this.isPlainIndex(change))
            createPlainIndexes.push(this.createIndex(table, change));
         else
            alterColumns.push(`ADD ${this.indexConstraint(change)}`);
      });

      // CHANGE FOREIGN KEYS
      droppedForeigns(foreignChanges.changes).forEach(name => {
         alterColumns.push(`DROP CONSTRAINT ${this._q(name)}`);
      });
      groupForeigns(foreignChanges.changes).forEach(group => {
         const [change] = group;
         alterColumns.push(`
            ADD CONSTRAINT ${this._q(change.constraintName)} 
            ${this._foreignColumns(group, name => this._q(name), this._q(change.refTable))} 
            ${change.onUpdate !== 'RESTRICT' ? `ON UPDATE ${change.onUpdate}` : ''}
            ${change.onDelete !== 'RESTRICT' ? `ON DELETE ${change.onDelete}` : ''}
         `);
      });

      // DROP FIELDS
      deletions.forEach(deletion => {
         alterColumns.push(`DROP ${this._q(deletion.name)}`);
      });

      // DROP INDEX
      indexChanges.deletions.forEach(deletion => {
         if (isConstraint(deletion.name, deletion.type))
            alterColumns.push(`DROP CONSTRAINT ${this._q(deletion.name)}`);
         else
            dropPlainIndexes.push(`DROP INDEX ${this._q(deletion.name)}`);
      });

      // DROP FOREIGN KEYS
      droppedForeigns(foreignChanges.deletions).forEach(name => {
         alterColumns.push(`DROP CONSTRAINT ${this._q(name)}`);
      });

      if (alterColumns.length)
         sql += alterColumns.join(', ');

      // Plain indexes are statements of their own: dropped before the columns they use, created after the new ones
      if (dropPlainIndexes.length || createPlainIndexes.length) {
         sql = [
            ...dropPlainIndexes,
            ...(alterColumns.length ? [sql] : []),
            ...createPlainIndexes
         ].join('; ');
      }

      if (newForeigns.length) {
         const hasOthers = alterColumns.length || dropPlainIndexes.length || createPlainIndexes.length;
         sql = `${hasOthers ? `${sql}; ` : ''}ALTER TABLE ${this._q(table)} ${newForeigns.join(',')}`;
      }

      return sql;
   }

   /** `"name" TYPE COMPUTED BY (expression)`: computed columns have no default and can't be NOT NULL */
   private _computedColumn (field: antares.TableField): string {
      const typeInfo = this.getTypeInfo(field.type);
      const length = typeInfo.length ? field.numLength || field.charLength || field.datePrecision : false;
      const type = field.type ? ` ${this._type(field.type, length ? `(${length}${field.numScale ? `,${field.numScale}` : ''})` : '')}` : '';
      return `${this._q(field.name)}${type} COMPUTED BY (${field.generated})`;
   }

   /** PRIMARY KEY or UNIQUE constraint clause of CREATE/ALTER TABLE */
   /** PRIMARY is the name the window gives to every primary key, but here it can be used once in a database: the server gives one */
   private indexConstraint (index: { name: string; type: string; fields: string[] }): string {
      const fields = index.fields.map(field => `${this._q(field)}`).join(',');
      const name = index.type === 'PRIMARY' && index.name === 'PRIMARY' ? '' : `CONSTRAINT ${this._q(index.name)} `;
      return `${name}${index.type === 'PRIMARY' ? 'PRIMARY KEY' : index.type} (${fields})`;
   }

   /** Created with CREATE [UNIQUE] INDEX: plain indexes and partial ones (Firebird 5+), constraints have no WHERE */
   private isPlainIndex (index: { type: string; where?: string }): boolean {
      return index.type === 'INDEX' || (index.type === 'UNIQUE' && !!index.where);
   }

   /** Index not backed by a constraint */
   private createIndex (table: string, index: { name: string; type?: string; fields: string[]; where?: string }): string {
      const fields = index.fields.map(field => `${this._q(field)}`).join(',');
      const unique = index.type === 'UNIQUE' ? 'UNIQUE ' : '';
      return `CREATE ${unique}INDEX ${this._q(index.name)} ON ${this._q(table)} (${fields})${index.where ? ` WHERE ${index.where}` : ''}`;
   }

   truncateTable (params: { schema: string; table: string }): string {
      const sql = `DELETE FROM ${this._q(params.table)}`;
      return sql;
   }

   dropTable (params: { schema: string; table: string }): string {
      const sql = `DROP TABLE ${this._q(params.table)}`;
      return sql;
   }

   dropView (params: { schema: string; view: string }): string {
      const sql = `DROP VIEW ${this._q(params.view)}`;
      return sql;
   }

   createView (params: antares.CreateViewParams): string {
      const sql = `CREATE VIEW ${this._q(params.name)} AS ${params.sql}`;
      return sql;
   }

   dropTrigger (params: { schema: string; trigger: string }): string {
      const sql = `DROP TRIGGER  ${this._q(params.trigger)}`;
      return sql;
   }

   private _triggerEvent ({ activation, event }: antares.CreateTriggerParams) {
      return `${activation} ${Array.isArray(event) ? event.join(' OR ') : event}`;
   }

   /** `settings`: of the trigger it takes the place of */
   createTrigger (params: antares.CreateTriggerParams, settings: { databaseEvent?: string; isInactive?: boolean; position?: number; security?: string } = {}): string {
      const { databaseEvent, isInactive, position, security } = settings;
      const sql = `
         CREATE TRIGGER ${this._q(params.name)}${databaseEvent ? '' : ` FOR ${this._q(params.table)}`}
         ${isInactive ? 'INACTIVE ' : ''}${databaseEvent ?? this._triggerEvent(params)}${position ? ` POSITION ${position}` : ''}${security ? ` SQL SECURITY ${security}` : ''}
         AS ${params.sql}
      `;
      return sql;
   }

   /** State, position, security and comment stay as they are, and the event of a trigger of the database, that can't change */
   alterTrigger (params: antares.CreateTriggerParams, { databaseEvent }: { databaseEvent?: string } = {}): string {
      const sql = `
         ALTER TRIGGER ${this._q(params.name)}
         ${databaseEvent ? '' : this._triggerEvent(params)}
         AS ${params.sql}
      `;
      return sql;
   }

   commentTrigger (trigger: string, comment: string): string {
      return `COMMENT ON TRIGGER ${this._q(trigger)} IS ${this._dialect.quoteString(comment)}`;
   }

   dropRoutine (params: { routine: string }): string {
      const sql = `DROP PROCEDURE ${this._q(params.routine)}`;
      return sql;
   }

   /** The type is written as it was declared (domain, character set...), unless the user changed it */
   private _parameterSql ({ name, type, length, declared, notNull, context, default: defaultValue }: antares.FunctionParam) {
      const isUnchanged = declared && declared.type === type && String(declared.length ?? '') === String(length ?? '');
      // Only the input ones can have a default value
      const defaultSql = defaultValue?.trim() && context === 'IN' ? ` = ${defaultValue.trim()}` : '';
      return `${this._q(name)} ${isUnchanged ? declared.sql : `${this._type(type, length ? `(${length})` : '')}${notNull ? ' NOT NULL' : ''}`}${defaultSql}`;
   }

   createRoutine (params: antares.CreateRoutineParams): string {
      const inParams = 'parameters' in params
         ? params.parameters
            .filter(param => param.context === 'IN')
            .reduce((acc: string[], curr) => {
               acc.push(this._parameterSql(curr));
               return acc;
            }, []).join(',')
         : '';

      const ourParams = 'parameters' in params
         ? params.parameters
            .filter(param => param.context === 'OUT')
            .reduce((acc: string[], curr) => {
               acc.push(this._parameterSql(curr));
               return acc;
            }, []).join(',')
         : '';

      const sql = `
         CREATE PROCEDURE ${this._q(params.name)}(${inParams})
         ${ourParams ? `RETURNS (${ourParams})` : ''}
         ${params.security ? `SQL SECURITY ${params.security}` : ''}
         AS 
            ${params.sql}
         `;

      return sql;
   }
}
