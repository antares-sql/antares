import dataTypes from 'common/data-types/mariadb';
import * as antares from 'common/interfaces/antares';

import { DdlGenerator, droppedForeigns, groupForeigns } from '../../core/DdlGenerator';
import { MySQLDialect } from './MySQLDialect';

/**
 * Builds DDL statements. Pure: returns SQL, never executes it.
 */
export class MySQLDdl extends DdlGenerator {
   private readonly _dialect = new MySQLDialect();

   constructor () {
      // MariaDB catalog: a superset of the MySQL one, so that both engines recognize every type
      super(dataTypes);
   }

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   createSchema (params: { name: string; collation?: string }): string {
      return `CREATE DATABASE ${this._q(params.name)}${params.collation ? ` COLLATE ${params.collation}` : ''}`;
   }

   alterSchema (params: { name: string; collation: string }): string {
      return `ALTER DATABASE ${this._q(params.name)} COLLATE ${params.collation}`;
   }

   dropSchema (params: { database: string }): string {
      return `DROP DATABASE ${this._q(params.database)}`;
   }

   createTable (params: antares.CreateTableParams): string {
      const {
         schema,
         fields,
         foreigns,
         indexes,
         checks,
         options
      } = params;
      const newColumns: string[] = [];
      const newIndexes: string[] = [];
      const newForeigns: string[] = [];
      const newChecks: string[] = [];

      let sql = `CREATE TABLE ${this._q(schema)}.${this._q(options.name)}`;

      // ADD FIELDS
      fields.forEach(field => {
         if (field.generated) {
            newColumns.push(this.columnDefinition(field, 'add'));
            return;
         }
         const typeInfo = this.getTypeInfo(field.type);
         const length = typeInfo.length ? field.enumValues || field.numLength || field.charLength || field.datePrecision : false;

         newColumns.push(`${this._q(field.name)} 
            ${field.type.toUpperCase()}${length ? `(${length}${field.numScale ? `,${field.numScale}` : ''})` : ''} 
            ${field.unsigned ? 'UNSIGNED' : ''} 
            ${field.zerofill ? 'ZEROFILL' : ''}
            ${field.nullable ? 'NULL' : 'NOT NULL'}
            ${field.autoIncrement ? 'AUTO_INCREMENT' : ''}
            ${field.default !== null ? `DEFAULT ${field.default || '\'\''}` : ''}
            ${field.comment ? `COMMENT ${this._str(field.comment)}` : ''}
            ${field.collation ? `COLLATE ${field.collation}` : ''}
            ${field.onUpdate ? `ON UPDATE ${field.onUpdate}` : ''}`);
      });

      // ADD INDEX
      indexes.forEach(index => {
         const fields = index.fields.map(field => `${this._q(field)}`).join(',');
         let type = index.type;

         if (type === 'PRIMARY')
            newIndexes.push(`PRIMARY KEY (${fields})`);
         else {
            if (type === 'UNIQUE')
               type = 'UNIQUE INDEX';

            newIndexes.push(`${type} ${this._q(index.name)} (${fields})`);
         }
      });

      // ADD FOREIGN KEYS
      groupForeigns(foreigns).forEach(group => {
         newForeigns.push(this._foreignSql(schema, group));
      });

      // ADD TABLE CHECKS
      checks.forEach(check => {
         if (!check.clause.trim().length) return;
         newChecks.push(`${check.name ? `CONSTRAINT ${this._q(check.name)} ` : ''}CHECK (${check.clause})`);
      });

      sql = `${sql} (${[...newColumns, ...newIndexes, ...newForeigns, ...newChecks].join(', ')}) COMMENT=${this._str(options.comment)}, COLLATE=${this._str(options.collation)}, ENGINE=${options.engine}`;

      return sql;
   }

   /** `group`: one item per column of the key. The schema is written only if it's not the one of the table */
   private _foreignSql (schema: string, group: antares.TableForeign[]): string {
      const [{ constraintName, refSchema, refTable, onUpdate, onDelete }] = group;
      const ref = `${refSchema && refSchema !== schema ? `${this._q(refSchema)}.` : ''}${this._q(refTable)}`;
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
         checkChanges,
         tableStructure,
         options
      } = params;

      const sql = `ALTER TABLE ${this._q(schema)}.${this._q(table)} `;
      const alterOptions: string[] = [];
      const alterCheckDrops: string[] = [];
      const alterColumns: { name: string; clause: string }[] = [];
      const alterKeys: string[] = [];
      const alterDrops: string[] = [];
      const alterQueryes: string[] = [];

      // OPTIONS
      if ('comment' in options) alterOptions.push(`COMMENT=${this._str(options.comment)}`);
      if ('engine' in options) alterOptions.push(`ENGINE=${options.engine}`);
      if ('autoIncrement' in options) alterOptions.push(`AUTO_INCREMENT=${+options.autoIncrement}`);
      if ('collation' in options) alterOptions.push(`COLLATE=${this._str(options.collation)}`);

      // ADD FIELDS
      additions.forEach(addition => {
         alterColumns.push({
            name: addition.name,
            clause: `ADD COLUMN ${this.columnDefinition(addition, 'add')}${this.columnPosition(addition.after)}`
         });
      });

      // CHANGE FIELDS (only modified or moved columns, see common/libs/tableDiff)
      const rebuiltDrops: string[] = [];
      changes.forEach(change => {
         // A regular column can't become generated, nor change its storage: it is dropped and added again
         const original = this.originalGeneration(change);
         const rebuild = change.generated && (!original.generated || (original.storage || 'VIRTUAL') !== (change.generatedStorage || 'VIRTUAL'));
         if (rebuild) {
            const fields = (tableStructure?.fields || []).map(field => field.name);
            const i = fields.indexOf(change.name);
            const after = change.after !== undefined ? change.after : i > 0 ? fields[i - 1] : i === 0 ? false : undefined;
            rebuiltDrops.push(`DROP COLUMN ${this._q(change.orgName)}`);
            alterColumns.push({
               name: change.name,
               clause: `ADD COLUMN ${this.columnDefinition(change, 'add')}${this.columnPosition(after)}`
            });
            return;
         }

         alterColumns.push({
            name: change.name,
            clause: `CHANGE COLUMN ${this._q(change.orgName)} ${this.columnDefinition(change, 'change')}${this.columnPosition(change.after)}`
         });
      });

      // Column clauses are applied in the order they are written and AFTER refers to the new names:
      // emitting them in the final column order places every column after an already positioned one
      const finalOrder = (tableStructure?.fields || []).map(field => field.name);
      const position = (name: string) => {
         const i = finalOrder.indexOf(name);
         return i === -1 ? Infinity : i;
      };
      alterColumns.sort((a, b) => position(a.name) - position(b.name));

      // ADD INDEX
      indexChanges.additions.forEach(addition => {
         const fields = addition.fields.map(field => `${this._q(field)}`).join(',');
         let type = addition.type;

         if (type === 'PRIMARY')
            alterKeys.push(`ADD PRIMARY KEY (${fields})`);
         else {
            if (type === 'UNIQUE')
               type = 'UNIQUE INDEX';

            alterKeys.push(`ADD ${type} ${this._q(addition.name)} (${fields})`);
         }
      });

      // ADD FOREIGN KEYS
      groupForeigns(foreignChanges.additions).forEach(group => {
         alterKeys.push(`ADD ${this._foreignSql(schema, group)}`);
      });

      // ADD TABLE CHECKS
      checkChanges.additions.forEach(addition => {
         if (!addition.clause.trim().length) return;
         alterKeys.push(`ADD ${addition.name ? `CONSTRAINT ${this._q(addition.name)} ` : ''}CHECK (${addition.clause})`);
      });

      // CHANGE INDEX
      indexChanges.changes.forEach(change => {
         if (change.oldType === 'PRIMARY')
            alterKeys.push('DROP PRIMARY KEY');
         else
            alterKeys.push(`DROP INDEX ${this._q(change.oldName)}`);

         const fields = change.fields.map(field => `${this._q(field)}`).join(',');
         let type = change.type;

         if (type === 'PRIMARY')
            alterKeys.push(`ADD PRIMARY KEY (${fields})`);
         else {
            if (type === 'UNIQUE')
               type = 'UNIQUE INDEX';

            alterKeys.push(`ADD ${type} ${this._q(change.name)} (${fields})`);
         }
      });

      // CHANGE FOREIGN KEYS
      droppedForeigns(foreignChanges.changes).forEach(name => {
         alterKeys.push(`DROP FOREIGN KEY ${this._q(name)}`);
      });
      groupForeigns(foreignChanges.changes).forEach(group => {
         alterKeys.push(`ADD ${this._foreignSql(schema, group)}`);
      });

      // CHANGE CHECK TABLE (dropped and re-added in the main statement: the new clause can use added or renamed columns)
      checkChanges.changes.forEach(change => {
         alterCheckDrops.push(`DROP CONSTRAINT ${this._q(change.oldName || change.name)}`);
         if (!change.clause.trim().length) return; // emptied clause: drop only
         alterKeys.push(`ADD ${change.name ? `CONSTRAINT ${this._q(change.name)} ` : ''}CHECK (${change.clause})`);
      });

      // DROP FIELDS
      deletions.forEach(deletion => {
         alterDrops.push(`DROP COLUMN ${this._q(deletion.name)}`);
      });

      // DROP INDEX
      indexChanges.deletions.forEach(deletion => {
         if (deletion.type === 'PRIMARY')
            alterDrops.push('DROP PRIMARY KEY');
         else
            alterDrops.push(`DROP INDEX ${this._q(deletion.name)}`);
      });

      // DROP FOREIGN KEYS
      droppedForeigns(foreignChanges.deletions).forEach(name => {
         alterDrops.push(`DROP FOREIGN KEY ${this._q(name)}`);
      });

      // DROP CHECK TABLE
      checkChanges.deletions.forEach(deletion => {
         alterCheckDrops.push(`DROP CONSTRAINT ${this._q(deletion.name)}`);
      });

      // A single statement for checks, options, columns and keys: at most one table rebuild.
      // Checks are dropped there too, so that columns they use can be renamed in the same statement
      const alterMain = [...alterCheckDrops, ...rebuiltDrops, ...alterOptions, ...alterColumns.map(column => column.clause), ...alterKeys];
      if (alterMain.length) alterQueryes.push(sql+alterMain.join(', '));
      if (alterDrops.length) alterQueryes.push(sql+alterDrops.join(', '));

      // RENAME
      if (options.name) alterQueryes.push(`RENAME TABLE ${this._q(schema)}.${this._q(table)} TO ${this._q(schema)}.${this._q(options.name)}`);

      return alterQueryes.join(';');
   }

   private columnDefinition (field: antares.TableField, mode: 'add' | 'change'): string {
      const typeInfo = this.getTypeInfo(field.type);
      const length = typeInfo.length ? field.enumValues || field.numLength || field.charLength || field.datePrecision : false;
      const collation = field.collation ? `COLLATE ${field.collation}` : '';
      const defaultValue = field.default !== null ? `DEFAULT ${field.default || '\'\''}` : '';
      const comment = field.comment ? `COMMENT ${this._str(field.comment)}` : '';
      // CHANGE COLUMN redefines the column: repeat its CHECK (or it is dropped), following a rename
      const check = mode === 'change' && field.check
         ? `\n            CHECK (${field.orgName && field.orgName !== field.name
            ? field.check.replaceAll(`${this._q(field.orgName)}`, `${this._q(field.name)}`)
            : field.check})`
         : '';

      // Generated columns: no DEFAULT, AUTO_INCREMENT or ON UPDATE; the collation belongs to the type
      if (field.generated) {
         return [
            `${this._q(field.name)} ${field.type.toUpperCase()}${length ? `(${length}${field.numScale ? `,${field.numScale}` : ''})` : ''}`,
            field.unsigned ? 'UNSIGNED' : '',
            field.zerofill ? 'ZEROFILL' : '',
            collation,
            `AS (${field.generated}) ${field.generatedStorage === 'STORED' ? 'STORED' : 'VIRTUAL'}`,
            field.nullable ? '' : 'NOT NULL',
            comment
         ].filter(Boolean).join(' ') + check;
      }

      return `${this._q(field.name)}
            ${field.type.toUpperCase()}${length ? `(${length}${field.numScale ? `,${field.numScale}` : ''})` : ''} 
            ${field.unsigned ? 'UNSIGNED' : ''} 
            ${field.zerofill ? 'ZEROFILL' : ''}
            ${field.nullable ? 'NULL' : 'NOT NULL'}
            ${field.autoIncrement ? 'AUTO_INCREMENT' : ''}
            ${mode === 'add' ? `${defaultValue}\n            ${comment}\n            ${collation}` : `${collation}\n            ${defaultValue}\n            ${comment}`}
            ${field.onUpdate ? `ON UPDATE ${field.onUpdate}` : ''}${check}`.trimEnd();
   }

   /** `undefined` keeps the current position, `false` means FIRST */
   private columnPosition (after: string | false | undefined): string {
      if (after === undefined) return '';
      return after ? `\n            AFTER ${this._q(after)}` : '\n            FIRST';
   }

   duplicateTable (params: { schema: string; table: string }): string {
      const sql = `CREATE TABLE ${this._q(params.schema)}.${this._q(`${params.table}_copy`)} LIKE ${this._q(params.schema)}.${this._q(params.table)}`;
      return sql;
   }

   truncateTable (params: { schema: string; table: string; force: boolean }): string {
      let sql = `TRUNCATE TABLE ${this._q(params.schema)}.${this._q(params.table)};`;
      if (params.force) {
         sql = `
            SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0;
            ${sql}
            SET FOREIGN_KEY_CHECKS=IFNULL(@OLD_FOREIGN_KEY_CHECKS, 1);
         `;
      }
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

   alterView ({ view }: { view: antares.AlterViewParams }): string {
      let sql = `
         USE ${this._q(view.schema)}; 
         ALTER ALGORITHM = ${view.algorithm}${view.definer ? ` DEFINER=${view.definer}` : ''} 
         SQL SECURITY ${view.security} 
         VIEW ${this._q(view.schema)}.${this._q(view.oldName)} AS ${view.sql} ${view.updateOption ? `WITH ${view.updateOption} CHECK OPTION` : ''}
      `;

      if (view.name !== view.oldName)
         sql += `; RENAME TABLE ${this._q(view.schema)}.${this._q(view.oldName)} TO ${this._q(view.schema)}.${this._q(view.name)}`;

      return sql;
   }

   createView (params: antares.CreateViewParams): string {
      const sql = `CREATE ALGORITHM = ${params.algorithm} ${params.definer ? `DEFINER=${params.definer} ` : ''}SQL SECURITY ${params.security} VIEW ${this._q(params.schema)}.${this._q(params.name)} AS ${params.sql} ${params.updateOption ? `WITH ${params.updateOption} CHECK OPTION` : ''}`;
      return sql;
   }

   dropTrigger (params: { schema: string; trigger: string }): string {
      const sql = `DROP TRIGGER ${this._q(params.schema)}.${this._q(params.trigger)}`;
      return sql;
   }

   createTrigger (params: antares.CreateTriggerParams): string {
      const sql = `CREATE ${params.definer ? `DEFINER=${params.definer} ` : ''}TRIGGER ${this._q(params.schema)}.${this._q(params.name)} ${params.activation} ${params.event} ON ${this._q(params.table)} FOR EACH ROW ${params.sql}`;
      return sql;
   }

   dropRoutine (params: { schema: string; routine: string }): string {
      const sql = `DROP PROCEDURE ${this._q(params.schema)}.${this._q(params.routine)}`;
      return sql;
   }

   createRoutine (params: antares.CreateRoutineParams): string {
      const parameters = 'parameters' in params
         ? params.parameters.reduce((acc: string[], curr) => {
            acc.push(`${curr.context} ${this._q(curr.name)} ${curr.type}${curr.length ? `(${curr.length})` : ''}`);
            return acc;
         }, []).join(',')
         : '';

      const sql = `CREATE ${params.definer ? `DEFINER=${params.definer} ` : ''}PROCEDURE ${this._q(params.schema)}.${this._q(params.name)}(${parameters})
         LANGUAGE SQL
         ${params.deterministic ? 'DETERMINISTIC' : 'NOT DETERMINISTIC'}
         ${params.dataAccess}
         SQL SECURITY ${params.security}
         COMMENT ${this._str(params.comment)}
         ${params.sql}`;

      return sql;
   }

   dropFunction (params: { schema: string; func: string }): string {
      const sql = `DROP FUNCTION ${this._q(params.schema)}.${this._q(params.func)}`;
      return sql;
   }

   createFunction (params: antares.CreateFunctionParams): string {
      const parameters = 'parameters' in params
         ? params.parameters.reduce((acc: string[], curr) => {
            acc.push(`${this._q(curr.name)} ${curr.type}${curr.length ? `(${curr.length})` : ''}`);
            return acc;
         }, []).join(',')
         : '';

      const body = params.returns ? params.sql : 'BEGIN\n  RETURN 0;\nEND';

      const sql = `CREATE ${params.definer ? `DEFINER=${params.definer} ` : ''}FUNCTION ${this._q(params.schema)}.${this._q(params.name)}(${parameters}) RETURNS ${params.returns || 'SMALLINT'}${params.returnsLength ? `(${params.returnsLength})` : ''}
         LANGUAGE SQL
         ${params.deterministic ? 'DETERMINISTIC' : 'NOT DETERMINISTIC'}
         ${params.dataAccess}
         SQL SECURITY ${params.security}
         COMMENT ${this._str(params.comment)}
         ${body}`;

      return sql;
   }

   dropEvent (params: { schema: string; scheduler: string }): string {
      const sql = `DROP EVENT ${this._q(params.schema)}.${this._q(params.scheduler)}`;
      return sql;
   }

   alterEvent ({ scheduler }: { scheduler: antares.AlterEventParams }): string {
      if (scheduler.execution === 'EVERY' && scheduler.every[0].includes('-'))
         scheduler.every[0] = `${this._str(scheduler.every[0])}`;

      const sql = `ALTER ${scheduler.definer ? ` DEFINER=${scheduler.definer}` : ''} EVENT ${this._q(scheduler.schema)}.${this._q(scheduler.oldName)} 
      ON SCHEDULE
         ${scheduler.execution === 'EVERY'
      ? `EVERY ${scheduler.every.join(' ')}${scheduler.starts ? ` STARTS ${this._str(scheduler.starts)}` : ''}${scheduler.ends ? ` ENDS ${this._str(scheduler.ends)}` : ''}`
      : `AT ${this._str(scheduler.at)}`}
      ON COMPLETION${!scheduler.preserve ? ' NOT' : ''} PRESERVE
      ${scheduler.name !== scheduler.oldName ? `RENAME TO ${this._q(scheduler.schema)}.${this._q(scheduler.name)}` : ''}
      ${scheduler.state}
      COMMENT ${this._str(scheduler.comment)}
      DO ${scheduler.sql}`;

      return sql;
   }

   createEvent (params: antares.CreateEventParams): string {
      const sql = `CREATE ${params.definer ? ` DEFINER=${params.definer}` : ''} EVENT ${this._q(params.schema)}.${this._q(params.name)} 
      ON SCHEDULE
         ${params.execution === 'EVERY'
      ? `EVERY ${params.every.join(' ')}${params.starts ? ` STARTS ${this._str(params.starts)}` : ''}${params.ends ? ` ENDS ${this._str(params.ends)}` : ''}`
      : `AT ${this._str(params.at)}`}
      ON COMPLETION${!params.preserve ? ' NOT' : ''} PRESERVE
      ${params.state}
      COMMENT ${this._str(params.comment)}
      DO ${params.sql}`;

      return sql;
   }

   enableEvent ({ schema, scheduler }: { schema: string; scheduler: string }): string {
      const sql = `ALTER EVENT ${this._q(schema)}.${this._q(scheduler)} ENABLE`;
      return sql;
   }

   disableEvent ({ schema, scheduler }: { schema: string; scheduler: string }): string {
      const sql = `ALTER EVENT ${this._q(schema)}.${this._q(scheduler)} DISABLE`;
      return sql;
   }

   killProcess (id: number): string {
      return `KILL ${id}`;
   }

   /** Stops only the statement: the connection, its session and its open transaction stay */
   killQuery (id: number): string {
      return `KILL QUERY ${id}`;
   }
}
