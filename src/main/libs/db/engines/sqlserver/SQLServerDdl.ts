import dataTypes from 'common/data-types/sqlserver';
import * as antares from 'common/interfaces/antares';

import { DdlGenerator, droppedForeigns, groupForeigns } from '../../core/DdlGenerator';
import { changeModule, changeTrigger, changeView, moduleHeader, triggerHeader, viewHeader, withLineFeeds } from './moduleText';
import type { SecurityPolicy } from './securityPolicies';
import { SQLServerDialect } from './SQLServerDialect';
import { unwrapDefault } from './SQLServerParsers';

/** A column as it is in the database before an ALTER TABLE (from getTableColumns) */
export type CurrentColumn = Pick<antares.TableField, 'name' | 'type' | 'charLength' | 'numLength' | 'numPrecision' | 'numScale' | 'datePrecision' | 'nullable' | 'default' | 'comment' | 'collation' | 'autoIncrement' | 'generated' | 'generatedStorage'>;

/** A column as sent by the UI: computed columns carry their expression */
type Field = antares.TableField & { defaultConstraint?: string; identity?: string };

/** Types with a collation */
const COLLATABLE = ['CHAR', 'VARCHAR', 'NCHAR', 'NVARCHAR', 'VARCHAR(MAX)', 'NVARCHAR(MAX)', 'TEXT', 'NTEXT'];

/**
 * Builds T-SQL DDL statements. Pure: returns SQL, never executes it.
 * Statements are joined in one batch: they run in order and stop at the first error.
 */
/* eslint-disable camelcase */
export interface ViewIndex {
   name: string;
   kind: string;
   is_unique: boolean;
   is_disabled: boolean;
   is_padded: boolean;
   fill_factor: number;
   ignore_dup_key: boolean;
   allow_row_locks: boolean;
   allow_page_locks: boolean;
   no_recompute: boolean;
   /** Only since SQL Server 2019 */
   optimize_for_sequential_key?: boolean;
   /** Quoted columns, as in SQL */
   keys: string | null;
   included: string | null;
   /** DATA_COMPRESSION options */
   compression: string | null;
   /** Filegroup or partition scheme */
   space: string | null;
   partition_column: string | null;
   comment: string | null;
}
/* eslint-enable camelcase */

export class SQLServerDdl extends DdlGenerator {
   private readonly _dialect = new SQLServerDialect();

   constructor () {
      super(dataTypes);
   }

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _ref (schema: string, name: string) {
      return `${this._q(schema)}.${this._q(name)}`;
   }

   private _str (value: string) {
      return this._dialect.quoteString(value);
   }

   private _objectId (schema: string, name: string) {
      return `OBJECT_ID(${this._str(this._ref(schema, name))})`;
   }

   /** Type with its length/precision: NVARCHAR(50), DECIMAL(10,2), DATETIME2(3), NVARCHAR(MAX) */
   typeSql (field: Pick<antares.TableField, 'type' | 'charLength' | 'numLength' | 'numPrecision' | 'numScale' | 'datePrecision'>): string {
      const type = field.type.toUpperCase();
      const info = this.getTypeInfo(type);
      const isCatalogType = this._dataTypes.some(group => group.types.some(t => t.name === type));
      if (!isCatalogType) return field.type; // User-defined alias types

      if (!info.length) return type;
      if (['DECIMAL', 'NUMERIC'].includes(type)) {
         const precision = field.numLength || field.numPrecision;
         if (!precision) return type;
         return `${type}(${precision}${field.numScale != null ? `,${field.numScale}` : ''})`;
      }

      const length = field.charLength || field.numLength || field.numPrecision || field.datePrecision;
      // A precision of 0 is valid for fractional seconds: TIME(0)
      if (['TIME', 'DATETIME2', 'DATETIMEOFFSET'].includes(type))
         return field.datePrecision != null ? `${type}(${field.datePrecision})` : type;
      return length ? `${type}(${length})` : type;
   }

   private _defaultName (table: string, column: string) {
      return `DF_${table}_${column}`;
   }

   /** Default value from the UI: an empty value is an empty string, string literals are Unicode (N'...') */
   private _defaultValue (value: string) {
      if (!value) return 'N\'\'';
      return value.startsWith('\'') ? `N${value}` : value;
   }

   /** Column definition of CREATE TABLE / ADD */
   private _columnSql (table: string, field: Field): string {
      // Computed columns: no type, NOT NULL only when PERSISTED
      if (field.generated) {
         const persisted = field.generatedStorage === 'STORED';
         return `${this._q(field.name)} AS (${field.generated})${persisted ? ' PERSISTED' : ''}${persisted && !field.nullable ? ' NOT NULL' : ''}`;
      }

      const parts = [this._q(field.name), this.typeSql(field)];
      if (field.collation && COLLATABLE.includes(field.type.toUpperCase())) parts.push(`COLLATE ${field.collation}`);
      if (field.autoIncrement) parts.push(`IDENTITY(${field.identity ?? '1,1'})`);
      parts.push(field.nullable ? 'NULL' : 'NOT NULL');
      if (field.default != null && !field.autoIncrement)
         parts.push(`CONSTRAINT ${this._q(field.defaultConstraint ?? this._defaultName(table, field.name))} DEFAULT (${this._defaultValue(field.default)})`);
      return parts.join(' ');
   }

   private _generationChanged (before: CurrentColumn, change: Field): boolean {
      if ((before.generated || null) !== (change.generated || null)) return true;
      return !!change.generated && (before.generatedStorage || 'VIRTUAL') !== (change.generatedStorage || 'VIRTUAL');
   }

   /** Sets (or removes, with an empty comment) the MS_Description of a table or column; `replace` drops the existing one */
   comment (schema: string, table: string, column: string | null, comment: string, replace = true, objectType = 'TABLE'): string {
      const levels = `@level0type = N'SCHEMA', @level0name = ${this._str(schema)}, @level1type = N'${objectType}', @level1name = ${this._str(table)}` +
         (column ? `, @level2type = N'COLUMN', @level2name = ${this._str(column)}` : '');
      const minor = column ? `COLUMNPROPERTY(${this._objectId(schema, table)}, ${this._str(column)}, 'ColumnId')` : '0';
      const statements = replace
         ? [
            `IF EXISTS (SELECT 1 FROM sys.extended_properties WHERE class = 1 AND major_id = ${this._objectId(schema, table)} AND minor_id = ${minor} AND name = N'MS_Description') ` +
         `EXEC sys.sp_dropextendedproperty @name = N'MS_Description', ${levels}`
         ]
         : [];
      if (comment)
         statements.push(`EXEC sys.sp_addextendedproperty @name = N'MS_Description', @value = ${this._str(comment)}, ${levels}`);
      return statements.join(';\n');
   }

   /** Drops the default constraint of a column, whatever its name */
   private _dropDefault (schema: string, table: string, column: string, n: number): string {
      // EXEC () accepts only variables and literals: the statement is built in the variable
      const variable = `@df${n}`;
      return `DECLARE ${variable} nvarchar(max) = (SELECT ${this._str(`ALTER TABLE ${this._ref(schema, table)} DROP CONSTRAINT `)} + QUOTENAME(dc.name) ` +
         'FROM sys.default_constraints dc ' +
         'JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id ' +
         `WHERE dc.parent_object_id = ${this._objectId(schema, table)} AND c.name = ${this._str(column)});\n` +
         `IF ${variable} IS NOT NULL EXEC (${variable})`;
   }

   /** Drops a primary key, unique constraint or index (unique ones can be either a constraint or an index) */
   private _dropIndex (schema: string, table: string, name: string): string {
      return `IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE parent_object_id = ${this._objectId(schema, table)} AND name = ${this._str(name)}) ` +
         `ALTER TABLE ${this._ref(schema, table)} DROP CONSTRAINT ${this._q(name)} ` +
         `ELSE DROP INDEX ${this._q(name)} ON ${this._ref(schema, table)}`;
   }

   /** A UNIQUE without WHERE and INCLUDE is a constraint, the others are indexes */
   private _isConstraint (index: antares.TableIndex) {
      return index.type === 'PRIMARY' || (index.type === 'UNIQUE' && !index.where && !this._included(index).length);
   }

   private _included ({ fields, include = [] }: antares.TableIndex) {
      return include.filter(column => !fields.includes(column));
   }

   private _keyColumns ({ fields, descending = [] }: antares.TableIndex) {
      return fields.map(field => `${this._q(field)}${descending.includes(field) ? ' DESC' : ''}`).join(', ');
   }

   /** CLUSTERED or NONCLUSTERED if it's not the default one, with a space before. An index that changed type has the default of the new one */
   private _kind ({ type, oldType, indexType }: antares.TableIndex) {
      const other = type === 'PRIMARY' ? 'NONCLUSTERED' : 'CLUSTERED';
      return indexType === other && (!oldType || oldType === type) ? ` ${other}` : '';
   }

   private _indexName (table: string, index: antares.TableIndex) {
      return index.type === 'PRIMARY' && (!index.name || index.name === 'PRIMARY') ? `PK_${table}` : index.name;
   }

   /** Constraint clause of CREATE TABLE / ADD CONSTRAINT */
   private _constraintSql (table: string, index: antares.TableIndex): string {
      const type = index.type === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE';
      return `CONSTRAINT ${this._q(this._indexName(table, index))} ${type}${this._kind(index)} (${this._keyColumns(index)})`;
   }

   private _createIndexSql (schema: string, table: string, index: antares.TableIndex): string {
      const include = this._included(index).map(column => this._q(column)).join(', ');
      return `CREATE${index.type === 'UNIQUE' ? ' UNIQUE' : ''}${this._kind(index)} INDEX ${this._q(index.name)} ON ${this._ref(schema, table)} (${this._keyColumns(index)})` +
         `${include ? ` INCLUDE (${include})` : ''}${index.where ? ` WHERE ${index.where}` : ''}`;
   }

   /** RESTRICT is not a SQL Server action: NO ACTION behaves the same */
   private _action (action: string) {
      const value = (action || 'NO ACTION').toUpperCase();
      return value === 'RESTRICT' ? 'NO ACTION' : value;
   }

   /**
    * ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY (dumps create the foreign keys after all the tables).
    * `group`: one item per column of the key
    */
   addForeignKey (schema: string, table: string, group: antares.TableForeign[]): string {
      return `ALTER TABLE ${this._ref(schema, table)} ADD ${this._foreignSql(schema, group)}`;
   }

   private _foreignSql (schema: string, group: antares.TableForeign[]): string {
      const [foreign] = group;
      return `CONSTRAINT ${this._q(foreign.constraintName)} ` +
         `${this._foreignColumns(group, name => this._q(name), this._ref(foreign.refSchema || schema, foreign.refTable))} ` +
         `ON UPDATE ${this._action(foreign.onUpdate)} ON DELETE ${this._action(foreign.onDelete)}`;
   }

   createTable (params: antares.CreateTableParams): string {
      return this.createTableStatements(params).join(';\n');
   }

   /** CREATE TABLE, then the statements for its indexes and its comments */
   createTableStatements (params: antares.CreateTableParams): string[] {
      const { schema, fields, foreigns, indexes, checks = [], options } = params;
      const table = options.name;
      const definitions = [
         ...fields.map(field => this._columnSql(table, field)),
         ...indexes.filter(index => this._isConstraint(index)).map(index => this._constraintSql(table, index)),
         ...groupForeigns(foreigns).map(group => this._foreignSql(schema, group)),
         ...checks.map(check => `CONSTRAINT ${this._q(check.name)} CHECK (${check.clause})`)
      ];
      const statements = [`CREATE TABLE ${this._ref(schema, table)} (\n   ${definitions.join(',\n   ')}\n)`];

      indexes.filter(index => !this._isConstraint(index)).forEach(index => statements.push(this._createIndexSql(schema, table, index)));
      if (options.comment) statements.push(this.comment(schema, table, null, options.comment, false));
      fields.filter(field => field.comment).forEach(field => statements.push(this.comment(schema, table, field.name, field.comment, false)));

      return statements;
   }

   /**
    * ALTER TABLE as a sequence of statements: constraints are dropped before the columns they use change,
    * and created again after. `current` holds the columns as they are (changes only alter what differs:
    * ALTER COLUMN fails on columns used by indexes even if nothing changes).
    */
   alterTable (params: antares.AlterTableParams, current: CurrentColumn[] = []): string {
      const { schema, table, additions, changes, deletions, indexChanges, foreignChanges, options } = params;
      const checkChanges = params.checkChanges ?? { additions: [], changes: [], deletions: [] };
      const ref = this._ref(schema, table);
      const statements: string[] = [];
      let defaults = 0;

      // Constraints that go away or change
      droppedForeigns([...foreignChanges.deletions, ...foreignChanges.changes])
         .forEach(name => statements.push(`ALTER TABLE ${ref} DROP CONSTRAINT ${this._q(name)}`));
      [...checkChanges.deletions.map(c => c.name), ...checkChanges.changes.map(c => c.oldName ?? c.name)]
         .forEach(name => statements.push(`ALTER TABLE ${ref} DROP CONSTRAINT ${this._q(name)}`));
      [...indexChanges.deletions.map(i => i.name), ...indexChanges.changes.map(i => i.oldName ?? i.name)]
         .forEach(name => statements.push(this._dropIndex(schema, table, name)));

      // Dropped columns: their default constraint first
      deletions.forEach(deletion => {
         statements.push(this._dropDefault(schema, table, deletion.name, ++defaults));
         statements.push(`ALTER TABLE ${ref} DROP COLUMN ${this._q(deletion.name)}`);
      });

      // Computed columns can not be altered: they are dropped (with their old name) and added again
      const rebuilt = new Set((changes as Field[]).filter(change => {
         const before = current.find(column => column.name === (change.orgName ?? change.name));
         return before && this._generationChanged(before, change);
      }));

      // Renamed columns
      changes.filter(change => change.orgName && change.orgName !== change.name && !rebuilt.has(change)).forEach(change => {
         statements.push(`EXEC sp_rename ${this._str(`${ref}.${this._q(change.orgName)}`)}, ${this._str(change.name)}, N'COLUMN'`);
      });

      additions.forEach(addition => {
         statements.push(`ALTER TABLE ${ref} ADD ${this._columnSql(table, addition)}`);
         if (addition.comment) statements.push(this.comment(schema, table, addition.name, addition.comment, false));
      });

      // Changed columns: only what differs from the current definition
      (changes as Field[]).forEach(change => {
         const before = current.find(column => column.name === (change.orgName ?? change.name));

         if (before && !!before.autoIncrement !== !!change.autoIncrement)
            throw new Error(`SQL Server can't add or remove IDENTITY on the existing column "${change.name}": create a new column instead`);

         if (rebuilt.has(change)) {
            if (!change.generated)
               throw new Error(`SQL Server can't turn the computed column "${change.name}" into a regular one: create a new column instead`);
            statements.push(this._dropDefault(schema, table, before.name, ++defaults));
            statements.push(`ALTER TABLE ${ref} DROP COLUMN ${this._q(before.name)}`);
            statements.push(`ALTER TABLE ${ref} ADD ${this._columnSql(table, change)}`);
            if (change.comment) statements.push(this.comment(schema, table, change.name, change.comment, false));
            return;
         }

         if (!change.generated) {
            const definitionChanged = !before ||
               this.typeSql(before) !== this.typeSql(change) ||
               !!before.nullable !== !!change.nullable ||
               (change.collation && before.collation !== change.collation);
            if (definitionChanged) {
               const collation = change.collation && COLLATABLE.includes(change.type.toUpperCase()) ? ` COLLATE ${change.collation}` : '';
               statements.push(`ALTER TABLE ${ref} ALTER COLUMN ${this._q(change.name)} ${this.typeSql(change)}${collation} ${change.nullable ? 'NULL' : 'NOT NULL'}`);
            }

            const defaultChanged = !before || (before.default ?? null) !== (change.default ?? null);
            if (defaultChanged && !change.autoIncrement) {
               statements.push(this._dropDefault(schema, table, change.name, ++defaults));
               if (change.default != null)
                  statements.push(`ALTER TABLE ${ref} ADD CONSTRAINT ${this._q(change.defaultConstraint ?? this._defaultName(table, change.name))} DEFAULT (${this._defaultValue(change.default)}) FOR ${this._q(change.name)}`);
            }
         }

         if (!before || (before.comment || '') !== (change.comment || ''))
            statements.push(this.comment(schema, table, change.name, change.comment || ''));
      });

      // New and changed constraints. The clustered index first: a new primary key takes its place if there is none
      const indexes = [...indexChanges.additions, ...indexChanges.changes];
      const isClustered = (index: antares.TableIndex) => this._kind(index) === ' CLUSTERED';
      [...indexes.filter(isClustered), ...indexes.filter(index => !isClustered(index))].forEach(index => {
         statements.push(this._isConstraint(index)
            ? `ALTER TABLE ${ref} ADD ${this._constraintSql(table, index)}`
            : this._createIndexSql(schema, table, index));
      });
      [...checkChanges.additions, ...checkChanges.changes]
         .forEach(check => statements.push(`ALTER TABLE ${ref} ADD CONSTRAINT ${this._q(check.name)} CHECK (${check.clause})`));
      groupForeigns([...foreignChanges.additions, ...foreignChanges.changes])
         .forEach(group => statements.push(`ALTER TABLE ${ref} ADD ${this._foreignSql(schema, group)}`));

      if (options.comment != null) statements.push(this.comment(schema, table, null, options.comment));
      if (options.name && options.name !== table)
         statements.push(`EXEC sp_rename ${this._str(ref)}, ${this._str(options.name)}`);

      return statements.join(';\n');
   }

   /** Structure only (columns, types, identity): constraints and indexes have names unique in the schema */
   duplicateTable (params: { schema: string; table: string }): string {
      return `SELECT * INTO ${this._ref(params.schema, `${params.table}_copy`)} FROM ${this._ref(params.schema, params.table)} WHERE 1 = 0`;
   }

   createDatabase (params: { name: string }): string {
      return `CREATE DATABASE ${this._q(params.name)}`;
   }

   createSchema (params: { name: string }): string {
      return `CREATE SCHEMA ${this._q(params.name)}`;
   }

   dropSchema (params: { database: string }): string {
      return `DROP SCHEMA ${this._q(params.database)}`;
   }

   truncateTable (params: { schema: string; table: string }): string {
      return `TRUNCATE TABLE ${this._ref(params.schema, params.table)}`;
   }

   /** TRUNCATE is refused on tables referenced by foreign keys: DELETE works, firing triggers and checking keys */
   deleteAllRows (params: { schema: string; table: string }): string {
      return `DELETE FROM ${this._ref(params.schema, params.table)}`;
   }

   dropTable (params: { schema: string; table: string }): string {
      return `DROP TABLE ${this._ref(params.schema, params.table)}`;
   }

   /** Also with foreign keys to it, dropped first: SQL Server has no DROP TABLE ... CASCADE. `table`: its quoted name */
   dropReferencedTable (table: string): string {
      return 'DECLARE @drop nvarchar(max) = N\'\';\n' +
         'SELECT @drop += N\'ALTER TABLE \' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) + N\'.\' + QUOTENAME(OBJECT_NAME(parent_object_id)) + N\' DROP CONSTRAINT \' + QUOTENAME(name) + N\';\' ' +
         `FROM sys.foreign_keys WHERE referenced_object_id = OBJECT_ID(${this._str(table)});\n` +
         'EXEC (@drop);\n' +
         `DROP TABLE IF EXISTS ${table}`;
   }

   /**
    * A table in a security policy can't be dropped: its predicates are removed first, the ones of the other tables stay.
    * All or nothing, a table that is still there must not lose them.
    */
   dropSecuredTable (table: string): string {
      const text = (column: string) => `${column} COLLATE DATABASE_DEFAULT`;
      return 'BEGIN TRY\nBEGIN TRANSACTION;\n' +
         'DECLARE @unbind nvarchar(max) = N\'\';\n' +
         `SELECT @unbind += N'ALTER SECURITY POLICY ' + QUOTENAME(OBJECT_SCHEMA_NAME(object_id)) + N'.' + QUOTENAME(OBJECT_NAME(object_id)) + N' DROP ' + ${text('predicate_type_desc')} + N' PREDICATE ON ' + ${this._str(table)} + COALESCE(N' ' + ${text('operation_desc')}, N'') + N';' ` +
         `FROM sys.security_predicates WHERE target_object_id = OBJECT_ID(${this._str(table)});\n` +
         'EXEC (@unbind);\n' +
         `${this.dropReferencedTable(table)};\n` +
         'COMMIT;\nEND TRY\nBEGIN CATCH\nIF @@TRANCOUNT > 0 ROLLBACK;\nTHROW;\nEND CATCH';
   }

   /** `ref`: quoted names. `orAdd`: a policy that is there, for other tables, takes the predicates too */
   createSecurityPolicy (ref: string, { isEnabled, isSchemaBound, isNotForReplication, predicates }: Omit<SecurityPolicy, 'schema' | 'name'>, orAdd = false): string {
      const adds = predicates.map(({ table, type, operation, definition }) => {
         // Stored in parentheses, that are not accepted here
         return `\n   ADD ${type} PREDICATE ${unwrapDefault(definition)} ON ${table}${operation ? ` ${operation}` : ''}`;
      }).join(',');
      const onOff = (value: boolean) => value ? 'ON' : 'OFF';
      const create = `CREATE SECURITY POLICY ${ref}${adds}\n   WITH (STATE = ${onOff(isEnabled)}, SCHEMABINDING = ${onOff(isSchemaBound)})${isNotForReplication ? ' NOT FOR REPLICATION' : ''}`;
      // In EXEC: the server checks an ALTER before it runs the IF
      return orAdd ? `IF OBJECT_ID(${this._str(ref)}) IS NULL EXEC (${this._str(create)})\nELSE EXEC (${this._str(`ALTER SECURITY POLICY ${ref}${adds}`)})` : create;
   }

   /** What is left of a policy whose tables were dropped */
   dropEmptyPolicy (ref: string): string {
      return `IF OBJECT_ID(${this._str(ref)}, N'SP') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sys.security_predicates WHERE object_id = OBJECT_ID(${this._str(ref)}))\n   DROP SECURITY POLICY ${ref}`;
   }

   createView (params: antares.CreateViewParams, orAlter = false): string {
      return `CREATE ${orAlter ? 'OR ALTER ' : ''}VIEW ${this._ref(params.schema, params.name)} AS\n${params.sql}`;
   }

   /** The definition of a view with the changes of the user. null if its text can't be read */
   changeView (definition: string | null, params: antares.CreateViewParams, orAlter: boolean): string | null {
      const text = withLineFeeds(definition ?? '');
      const header = viewHeader(text);
      return header && changeView(text, header, { orAlter, name: this._ref(params.schema, params.name), sql: params.sql.trim() });
   }

   /** An index of a view, with the options that are not the default ones */
   private _viewIndex (ref: string, index: ViewIndex): string {
      const isColumnstore = index.kind.includes('COLUMNSTORE');
      const options = [
         index.is_padded && 'PAD_INDEX = ON',
         index.fill_factor && `FILLFACTOR = ${index.fill_factor}`,
         index.ignore_dup_key && 'IGNORE_DUP_KEY = ON',
         index.no_recompute && 'STATISTICS_NORECOMPUTE = ON',
         !isColumnstore && !index.allow_row_locks && 'ALLOW_ROW_LOCKS = OFF',
         !isColumnstore && !index.allow_page_locks && 'ALLOW_PAGE_LOCKS = OFF',
         index.optimize_for_sequential_key && 'OPTIMIZE_FOR_SEQUENTIAL_KEY = ON',
         index.compression
      ].filter(Boolean);
      const columns = isColumnstore ? `(${index.included})` : `(${index.keys})${index.included ? ` INCLUDE (${index.included})` : ''}`;
      const space = index.space ? ` ON ${this._q(index.space)}${index.partition_column ? `(${this._q(index.partition_column)})` : ''}` : '';
      return `CREATE${index.is_unique ? ' UNIQUE' : ''} ${index.kind} INDEX ${this._q(index.name)} ON ${ref} ${columns}${options.length ? ` WITH (${options.join(', ')})` : ''}${space}`;
   }

   /**
    * Statements of the indexes of a view, each with the name of its index. With `isPortable` they leave out what another
    * server or database may not have: filegroup, partitions and options of the last versions.
    */
   createViewIndexes ({ schema, name, indexes, isPortable }: { schema: string; name: string; indexes: ViewIndex[]; isPortable?: boolean }): { index: string; sql: string }[] {
      const ref = this._ref(schema, name);
      const portable = (index: ViewIndex): ViewIndex => ({
         ...index, space: null, compression: index.partition_column ? null : index.compression, optimize_for_sequential_key: false
      });
      return [
         ...indexes.flatMap(index => [
            { index: index.name, sql: this._viewIndex(ref, isPortable ? portable(index) : index) },
            ...(index.comment === null
               ? []
               : [{
                  index: index.name,
                  sql: `EXEC sys.sp_addextendedproperty N'MS_Description', ${this._str(index.comment)}, 'SCHEMA', ${this._str(schema)}, 'VIEW', ${this._str(name)}, 'INDEX', ${this._str(index.name)}`
               }])
         ]),
         // At the end, as no index can be created when the clustered one is disabled
         ...indexes.filter(index => index.is_disabled).map(index => ({ index: index.name, sql: `ALTER INDEX ${this._q(index.name)} ON ${ref} DISABLE` }))
      ];
   }

   /**
    * SQL Server drops the indexes of a view at every change of it: they are created again with it, or nothing changes.
    * `sql` is CREATE OR ALTER VIEW, `oldName` the view to drop if this one takes its place.
    */
   alterIndexedView (params: { schema: string; name: string; sql: string; oldName?: string; indexes: ViewIndex[] }): string {
      const { schema, name, sql, oldName, indexes } = params;
      // Each one in its own EXEC: a CREATE VIEW must be alone in its batch, and the errors go to the CATCH
      const execute = (statement: string) => `EXEC (${this._str(statement)});`;
      return [
         'DECLARE @index NVARCHAR(128), @message NVARCHAR(2048);',
         'BEGIN TRY',
         'BEGIN TRANSACTION;',
         execute(sql),
         ...this.createViewIndexes({ schema, name, indexes }).flatMap(({ index, sql: statement }) => [`SET @index = ${this._str(index)};`, execute(statement)]),
         'SET @index = NULL;',
         ...(oldName ? [execute(this.dropView({ schema, view: oldName }))] : []),
         'COMMIT;',
         'END TRY',
         'BEGIN CATCH',
         'IF @@TRANCOUNT > 0 ROLLBACK;',
         'IF @index IS NULL THROW;',
         'SET @message = LEFT(CONCAT(N\'The view has not been changed, as its index \', @index, N\' can\'\'t be created again: \', ERROR_MESSAGE()), 2048);',
         'THROW 50000, @message, 1;',
         'END CATCH'
      ].join('\n');
   }

   /** The definition of a trigger with the changes of the user. null if its text can't be read */
   changeTrigger (definition: string | null, current: { activation: string; event: string[] }, params: antares.CreateTriggerParams, orAlter: boolean): string | null {
      const text = withLineFeeds(definition ?? '');
      const header = triggerHeader(text);
      if (!header) return null;

      const events = [params.event].flat();
      const isSameEvent = params.activation === current.activation && [...events].sort().join() === [...current.event].sort().join();
      return changeTrigger(text, header, {
         orAlter,
         name: this._ref(params.schema, params.name),
         table: this._ref(params.schema, params.table),
         ...(isSameEvent ? {} : { event: `${params.activation} ${events.join(', ')}` }),
         sql: params.sql.trim()
      });
   }

   /** A trigger runs first or last among the ones of an event */
   triggerOrder (params: { schema: string; trigger: string; order: 'First' | 'Last'; event: string }): string {
      const name = this._dialect.literals.string(this._ref(params.schema, params.trigger));
      return `EXEC sp_settriggerorder @triggername = ${name}, @order = '${params.order}', @stmttype = '${params.event}'`;
   }

   /** Events as a list: INSERT, UPDATE */
   createTrigger (params: antares.CreateTriggerParams, orAlter = false): string {
      const events = Array.isArray(params.event) ? params.event.join(', ') : params.event;
      return `CREATE ${orAlter ? 'OR ALTER ' : ''}TRIGGER ${this._ref(params.schema, params.name)} ON ${this._ref(params.schema, params.table)} ` +
         `${params.activation} ${events} AS\n${params.sql}`;
   }

   /** Names are written without the @ in the UI. The type is written as it was declared (schema of a user type, READONLY...), unless the user changed it */
   private _parameterSql ({ name, type, length, declared, context, default: defaultValue }: antares.FunctionParam): string {
      const isUnchanged = declared && declared.type === type && String(declared.length ?? '') === String(length ?? '');
      const typeSql = isUnchanged ? declared.sql : `${type}${length ? `(${length})` : ''}`;
      const defaultSql = defaultValue?.trim() ? ` = ${defaultValue.trim()}` : '';
      const output = ['OUT', 'INOUT', 'OUTPUT'].includes((context || '').toUpperCase()) ? ' OUTPUT' : '';
      return `${name.startsWith('@') ? name : `@${name}`} ${typeSql}${defaultSql}${output}`;
   }

   private _returns ({ returns, returnsLength }: { returns?: string; returnsLength?: number | string }) {
      return `${returns}${returnsLength ? `(${returnsLength})` : ''}`;
   }

   /**
    * The definition of a procedure or a function with the changes of the user, and the rest of its text as it is.
    * null if the text can't be read: it's then written from what is known of it.
    */
   changeModule (definition: string | null, current: antares.FunctionParam[], params: antares.CreateRoutineParams | antares.CreateFunctionParams, orAlter: boolean, currentReturns?: { returns: string; returnsLength: number | string }): string | null {
      const text = withLineFeeds(definition ?? '');
      const header = moduleHeader(text);
      if (!header || header.parameters.length !== current.length) return null;

      const context = header.returns ? { context: 'IN' } : {};
      const submitted = params.parameters ?? [];
      const nameOf = ({ name }: antares.FunctionParam) => name.replace(/^@/, '').toLowerCase();
      const indexOf = (list: antares.FunctionParam[], param: antares.FunctionParam) => list.findIndex(other => nameOf(other) === nameOf(param));
      const parameters = submitted.map((param, i) => {
         // The window gives other ids to the parameters: a renamed one is known by its place
         const isRenamed = submitted.length === current.length && indexOf(current, param) === -1 && indexOf(submitted, current[i]) === -1;
         const index = isRenamed ? i : indexOf(current, param);
         const sql = this._parameterSql({ ...param, ...context });
         return index > -1 && sql === this._parameterSql({ ...current[index], ...context }) ? { index } : { index, sql };
      });
      if (parameters.filter(({ index }) => index > -1).some(({ index }, i, all) => i > 0 && index <= all[i - 1].index)) return null;

      const changes = { orAlter, name: this._ref(params.schema, params.name), parameters, sql: params.sql.trim() };
      if (!header.returns) return changeModule(text, header, changes);

      const func = params as antares.CreateFunctionParams;
      const isTableVariable = text[header.returns.start] === '@';
      // All that follows RETURNS is in the editor
      if (isTableVariable || changes.sql.startsWith('@')) {
         const isStillTable = (func.returns || '').toUpperCase() === 'TABLE' && changes.sql.startsWith('@');
         const sql = isStillTable ? changes.sql : `${this._returns(func)}\nAS\n${changes.sql}`;
         return changeModule(text, { ...header, body: header.returns.start }, { ...changes, sql });
      }
      const returns = this._returns(func);
      return changeModule(text, header, { ...changes, ...(returns !== this._returns(currentReturns ?? {}) ? { returns } : {}) });
   }

   createRoutine (params: antares.CreateRoutineParams, orAlter = false): string {
      const parameters = (params.parameters ?? []).map(param => this._parameterSql(param));
      const parametersSql = parameters.length ? `\n   ${parameters.join(',\n   ')}` : '';
      return `CREATE ${orAlter ? 'OR ALTER ' : ''}PROCEDURE ${this._ref(params.schema, params.name)}${parametersSql}\nAS\n${params.sql}`;
   }

   /**
    * Scalar functions return a type. Table-valued ones have returns = TABLE: an inline function's body is
    * RETURN (SELECT ...), a multi-statement function's sql is all that follows RETURNS (@t TABLE (...) AS BEGIN ... END)
    */
   createFunction (params: antares.CreateFunctionParams, orAlter = false): string {
      const parameters = (params.parameters ?? []).map(param => this._parameterSql({ ...param, context: 'IN' }));
      const head = `CREATE ${orAlter ? 'OR ALTER ' : ''}FUNCTION ${this._ref(params.schema, params.name)} (${parameters.join(', ')})`;
      const sql = params.sql.trim();

      if ((params.returns || '').toUpperCase() === 'TABLE')
         return sql.startsWith('@') ? `${head}\nRETURNS ${sql}` : `${head}\nRETURNS TABLE\nAS\n${sql}`;

      return `${head}\nRETURNS ${this._returns(params)}\nAS\n${sql}`;
   }

   dropView (params: { schema: string; view: string }): string {
      return `DROP VIEW ${this._ref(params.schema, params.view)}`;
   }

   dropTrigger (params: { schema: string; trigger: string }): string {
      return `DROP TRIGGER ${this._ref(params.schema, params.trigger)}`;
   }

   enableTrigger (params: { schema: string; trigger: string; table: string }): string {
      return `ENABLE TRIGGER ${this._ref(params.schema, params.trigger)} ON ${this._ref(params.schema, params.table)}`;
   }

   disableTrigger (params: { schema: string; trigger: string; table: string }): string {
      return `DISABLE TRIGGER ${this._ref(params.schema, params.trigger)} ON ${this._ref(params.schema, params.table)}`;
   }

   dropRoutine (params: { schema: string; routine: string }): string {
      return `DROP PROCEDURE ${this._ref(params.schema, params.routine)}`;
   }

   dropFunction (params: { schema: string; func: string }): string {
      return `DROP FUNCTION ${this._ref(params.schema, params.func)}`;
   }

   killProcess (id: number): string {
      if (!Number.isInteger(Number(id))) throw new Error(`Invalid session id: ${id}`);
      return `KILL ${Number(id)}`;
   }
}
