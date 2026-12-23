import dataTypes from 'common/data-types/duckdb';
import * as antares from 'common/interfaces/antares';

import { DdlGenerator } from '../../core/DdlGenerator';
import { DuckDBDialect } from './DuckDBDialect';

type TypedField = Pick<antares.TableField, 'type' | 'numLength' | 'numPrecision' | 'numScale'> & { collation?: string };
type TriggerDefinition = Pick<antares.CreateTriggerParams, 'name' | 'activation' | 'event' | 'table' | 'sql'> & { schema?: string };

type SequenceDefinition = Omit<antares.SequenceDetails, 'schema'> & { schema?: string };

/** Column with a default that uses a sequence */
export interface SequenceUser {
   schema: string;
   table: string;
   name: string;
   default: string;
}

/** A table as it is in the database, to change it */
export interface CurrentTable {
   columns: antares.TableField[];
   checks: antares.TableCheck[];
   /** Names of the UNIQUE constraints: the other unique indexes were made by CREATE UNIQUE INDEX */
   uniqueConstraints: string[];
   triggers: TriggerDefinition[];
   comment: string;
}

export interface TableDefinition {
   /** Without it names are not qualified (SQL dumps) */
   schema?: string;
   name: string;
   fields: antares.TableField[];
   indexes: antares.TableIndex[];
   foreigns: antares.TableForeign[];
   checks?: antares.TableCheck[];
   comment?: string;
   /** UNIQUE indexes to write as constraints */
   uniqueConstraints?: string[];
}

/**
 * Copy of the rows of a table that references itself: DuckDB wants the parents already in the table, not in the same
 * statement. The rows are marked and copied a level at a time, from the ones without a parent.
 */
export interface CopyByLevel {
   /** Marks the rows whose parents have a lower level: none when there are no more levels */
   mark: (level: number) => string;
   /** Without a level, the rows never marked: their parents are missing, or are themselves */
   copy: (level?: number) => string;
}

const LEVEL_COLUMN = 'Antares_level';

/** Foreign keys of a table to its own rows */
export const isSelfReference = (foreign: antares.TableForeign, schema: string | undefined, table: string) =>
   foreign.refTable.toLowerCase() === table.toLowerCase() && (foreign.refSchema || schema) === schema;

/**
 * Builds DDL statements. Pure: returns SQL, never executes it.
 */
export class DuckDBDdl extends DdlGenerator {
   constructor (private readonly _dialect = new DuckDBDialect()) {
      super(dataTypes);
   }

   private _q (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   private _ref (schema: string | undefined, name: string) {
      return this._dialect.objectRef(schema, name);
   }

   /** Table with the columns and the rows of a data file */
   /** `emptyText`: text columns whose empty cells become empty text instead of NULL */
   createTableFrom ({ schema, table }: { schema: string; table: string }, source: string, emptyText: string[] = []): string {
      const replace = emptyText.length
         ? ` REPLACE (${emptyText.map(name => `coalesce(${this._q(name)}, '') AS ${this._q(name)}`).join(', ')})`
         : '';
      return `CREATE TABLE ${this._ref(schema, table)} AS SELECT *${replace} FROM ${source}`;
   }

   typeSql (field: TypedField): string {
      if (field.type.toUpperCase() === 'VARCHAR' && field.collation) return `${field.type} COLLATE ${field.collation}`;
      const precision = field.numLength || field.numPrecision;
      if (field.type.toUpperCase() !== 'DECIMAL' || !precision) return field.type; // Types hold names and labels: case matters
      return `DECIMAL(${precision},${field.numScale || 0})`;
   }

   private _default (field: antares.TableField): string | null {
      if (field.generated || field.default === null || field.default === undefined) return null;
      return field.default || '\'\'';
   }

   private _columnSql (field: antares.TableField): string {
      const head = `${this._q(field.name)} ${this.typeSql(field)}`;
      if (field.generated) return `${head} GENERATED ALWAYS AS (${field.generated}) VIRTUAL`;

      const defaultValue = this._default(field);
      return [
         head,
         field.nullable ? '' : 'NOT NULL',
         defaultValue !== null ? `DEFAULT ${defaultValue}` : ''
      ].filter(Boolean).join(' ');
   }

   /** Columns of an index: names that are not columns of the table are expressions */
   private _indexColumns (index: antares.TableIndex, columns: string[]) {
      return index.fields.map(field => columns.includes(field) ? this._q(field) : `(${field})`).join(', ');
   }

   createIndex (schema: string | undefined, table: string, index: antares.TableIndex, columns: string[]): string {
      return `CREATE ${index.type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX ${this._q(index.name)} ON ${this._ref(schema, table)} (${this._indexColumns(index, columns)})`;
   }

   dropIndex (schema: string, name: string): string {
      return `DROP INDEX ${this._ref(schema, name)}`;
   }

   /** Foreign keys on several columns come as one item per column, with the same constraint name */
   private _groupForeigns (foreigns: antares.TableForeign[]): antares.TableForeign[][] {
      const groups = new Map<string, antares.TableForeign[]>();
      for (const foreign of foreigns)
         groups.set(foreign.constraintName, [...groups.get(foreign.constraintName) ?? [], foreign]);

      return [...groups.values()];
   }

   private _foreignKeys (schema: string | undefined, foreigns: antares.TableForeign[]): string[] {
      return this._groupForeigns(foreigns).map(group => {
         const columns = group.map(foreign => this._q(foreign.field)).join(', ');
         const refColumns = group.map(foreign => this._q(foreign.refField)).join(', ');
         const table = this._ref(group[0].refSchema || schema, group[0].refTable);
         return `FOREIGN KEY (${columns}) REFERENCES ${table} (${refColumns})`;
      });
   }

   createTableStructure ({ schema, name, fields, indexes, foreigns, checks = [], uniqueConstraints = [] }: TableDefinition): string {
      const constraints = indexes
         .filter(index => index.type === 'PRIMARY' || (index.type === 'UNIQUE' && uniqueConstraints.includes(index.name)))
         .map(index => `${index.type === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE'} (${index.fields.map(field => this._q(field)).join(', ')})`);

      const definitions = [
         ...fields.map(field => this._columnSql(field)),
         ...constraints,
         ...this._foreignKeys(schema, foreigns),
         ...checks.map(check => `CHECK (${check.clause})`)
      ];
      return `CREATE TABLE ${this._ref(schema, name)} (\n   ${definitions.join(',\n   ')}\n)`;
   }

   /** Indexes and comments of a table: after its data, inserting rows in an indexed table is slower */
   createTableExtras ({ schema, name, fields, indexes, comment, uniqueConstraints = [] }: TableDefinition): string[] {
      const columns = fields.map(field => field.name);
      return [
         ...indexes
            .filter(index => index.type !== 'PRIMARY' && !uniqueConstraints.includes(index.name))
            .map(index => this.createIndex(schema, name, index, columns)),
         ...(comment ? [this.commentTable(schema, name, comment)] : []),
         ...fields.filter(field => field.comment).map(field => this.commentColumn(schema, name, field.name, field.comment))
      ];
   }

   createTable (params: antares.CreateTableParams): string[] {
      const table: TableDefinition = {
         schema: params.schema,
         name: params.options.name,
         fields: params.fields,
         indexes: params.indexes,
         foreigns: params.foreigns,
         checks: params.checks,
         comment: params.options.comment
      };
      return [this.createTableStructure(table), ...this.createTableExtras(table)];
   }

   /** An empty comment removes it */
   private _commentValue (comment: string | undefined) {
      return comment ? this._dialect.quoteString(comment) : 'NULL';
   }

   commentTable (schema: string | undefined, table: string, comment: string): string {
      return `COMMENT ON TABLE ${this._ref(schema, table)} IS ${this._commentValue(comment)}`;
   }

   commentColumn (schema: string | undefined, table: string, column: string, comment: string): string {
      return `COMMENT ON COLUMN ${this._ref(schema, table)}.${this._q(column)} IS ${this._commentValue(comment)}`;
   }

   commentView (schema: string | undefined, view: string, comment: string): string {
      return `COMMENT ON VIEW ${this._ref(schema, view)} IS ${this._commentValue(comment)}`;
   }

   /** Name a column had before the change, null for the new ones */
   private _oldName (params: antares.AlterTableParams, field: antares.TableField): string | null {
      if (params.additions.some(addition => addition.name === field.name)) return null;
      const change = params.changes.find(({ name }) => name === field.name);
      return change?.orgName ?? field.name;
   }

   /**
    * ALTER statements for the changes, or null when the table must be rebuilt: ALTER TABLE can't move columns, nor
    * change foreign keys, checks and generated columns. DuckDB refuses some of these statements too, e.g. on
    * tables with indexes: the client rebuilds the table then.
    */
   alterTable (params: antares.AlterTableParams, current: CurrentTable): string[] | null {
      const { schema, table, deletions, tableStructure, indexChanges, foreignChanges, checkChanges, options } = params;
      const changed = (changes?: { additions: unknown[]; changes: unknown[]; deletions: unknown[] }) =>
         !!changes && changes.additions.length + changes.changes.length + changes.deletions.length > 0;
      if (changed(foreignChanges) || changed(checkChanges)) return null;

      const alter = (action: string) => `ALTER TABLE ${this._ref(schema, table)} ${action}`;
      const { fields } = tableStructure;
      const columns = fields.map(field => field.name);

      // Indexes: the ones made by constraints can't be dropped
      const isIndex = (index: antares.TableIndex, name: string) =>
         index.type !== 'PRIMARY' && index.oldType !== 'PRIMARY' && !current.uniqueConstraints.includes(name);
      const replaced = indexChanges.changes.map(index => ({ index, oldName: index.oldName ?? index.name }));
      if (!replaced.every(({ index, oldName }) => isIndex(index, oldName)) || !indexChanges.deletions.every(index => isIndex(index, index.name)))
         return null;

      const droppedIndexes = [...replaced.map(({ oldName }) => oldName), ...indexChanges.deletions.map(index => index.name)]
         .map(name => this.dropIndex(schema, name));
      const createdIndexes = [...indexChanges.additions, ...replaced.map(({ index }) => index)].map(index => index.type === 'PRIMARY'
         ? alter(`ADD PRIMARY KEY (${index.fields.map(field => this._q(field)).join(', ')})`)
         : this.createIndex(schema, table, index, columns));

      // Columns: the existing ones in the same order, then the new ones
      const isDeleted = (name: string) => deletions.some(deletion => (deletion.orgName ?? deletion.name) === name);
      const expected = current.columns.filter(column => !isDeleted(column.name)).map(column => column.name);
      const oldNames = fields.map(field => this._oldName(params, field));
      const isSameOrder = oldNames.every((name, i) => name === (expected[i] ?? null)) && oldNames.length >= expected.length;
      if (!isSameOrder || deletions.some(deletion => deletion.generated)) return null;

      const statements: string[] = [];
      const comments: string[] = [];

      for (const [i, field] of fields.entries()) {
         const before = current.columns.find(column => column.name === oldNames[i]);
         const defaultValue = this._default(field);

         if (!before) {
            if (field.generated || !field.nullable) return null;
            statements.push(alter(`ADD COLUMN ${this._columnSql(field)}`));
            if (field.comment) comments.push(this.commentColumn(schema, table, field.name, field.comment));
            continue;
         }

         if ((before.generated || null) !== (field.generated || null)) return null;

         const name = this._q(field.name);
         if (before.name !== field.name) statements.push(alter(`RENAME COLUMN ${this._q(before.name)} TO ${name}`));
         if (this.typeSql(before) !== this.typeSql(field)) {
            if (field.generated) return null;
            statements.push(alter(`ALTER COLUMN ${name} SET DATA TYPE ${this.typeSql(field)}`));
         }
         if (this._default(before) !== defaultValue)
            statements.push(alter(`ALTER COLUMN ${name} ${defaultValue === null ? 'DROP DEFAULT' : `SET DEFAULT ${defaultValue}`}`));
         if (!field.generated && !!before.nullable !== !!field.nullable)
            statements.push(alter(`ALTER COLUMN ${name} ${field.nullable ? 'DROP' : 'SET'} NOT NULL`));
         if ((before.comment || '') !== (field.comment || ''))
            comments.push(this.commentColumn(schema, table, field.name, field.comment));
      }

      if (options.comment !== undefined && (options.comment || '') !== (current.comment || ''))
         comments.push(this.commentTable(schema, table, options.comment));

      return [
         ...droppedIndexes,
         ...deletions.map(deletion => alter(`DROP COLUMN ${this._q(deletion.orgName ?? deletion.name)}`)),
         ...statements,
         ...createdIndexes,
         ...comments,
         ...(tableStructure.name !== table ? [alter(`RENAME TO ${this._q(tableStructure.name)}`)] : [])
      ];
   }

   /** Checks of the table after the changes */
   private _changedChecks (current: antares.TableCheck[], changes: antares.AlterTableParams['checkChanges']): antares.TableCheck[] {
      if (!changes) return current;
      const kept = current
         .filter(check => !changes.deletions.some(deletion => (deletion.oldName ?? deletion.name) === check.name))
         .map(check => changes.changes.find(change => (change.oldName ?? change.name) === check.name) ?? check);
      return [...kept, ...changes.additions];
   }

   /**
    * Recreates the table with its new structure and copies its rows: to run in a transaction.
    * DuckDB refuses it (and nothing changes) if the table is referenced by foreign keys.
    */
   rebuildTable (params: antares.AlterTableParams, current: CurrentTable): (string | CopyByLevel)[] {
      const { schema, table, tableStructure, options } = params;
      const { name, fields } = tableStructure;
      const temporary = `Antares_${table}_tmp`;
      const isItself = (foreign: antares.TableForeign) => isSelfReference(foreign, schema, table);
      const selfReferences = this._groupForeigns(tableStructure.foreigns.filter(isItself));

      const definition: TableDefinition = {
         schema,
         name,
         fields,
         indexes: tableStructure.indexes,
         foreigns: tableStructure.foreigns.map(foreign => isItself(foreign) ? { ...foreign, refTable: name } : foreign),
         checks: this._changedChecks(current.checks, params.checkChanges),
         comment: options.comment ?? current.comment,
         uniqueConstraints: current.uniqueConstraints
      };

      const copied = fields
         .map(field => ({ field, oldName: this._oldName(params, field) }))
         .filter(({ field, oldName }) => oldName !== null && !field.generated);
      const insertFields = copied.map(({ field }) => this._q(field.name)).join(', ');
      const selectFields = copied.map(({ oldName }) => this._q(oldName)).join(', ');

      const copy = `INSERT INTO ${this._ref(schema, name)} (${insertFields}) SELECT ${selectFields} FROM ${this._ref(schema, temporary)}`;
      const level = this._q(LEVEL_COLUMN);

      /** Condition on the rows whose parent, if any, has a lower level */
      const hasParent = (group: antares.TableForeign[], lowerThan: number) => {
         const pairs = group.map(foreign => [foreign.field, foreign.refField].map(column => {
            const field = fields.find(({ name }) => name === column);
            return field ? this._oldName(params, field) : null;
         }));
         if (pairs.flat().includes(null)) return 'TRUE'; // A new column has no values to compare
         return `(${[
            ...pairs.map(([column]) => `child.${this._q(column)} IS NULL`),
            `EXISTS (SELECT 1 FROM ${this._ref(schema, temporary)} AS parent WHERE parent.${level} < ${lowerThan} AND ${
               pairs.map(([column, refColumn]) => `parent.${this._q(refColumn)} = child.${this._q(column)}`).join(' AND ')})`
         ].join(' OR ')})`;
      };
      const copyByLevel: CopyByLevel = {
         mark: number => `UPDATE ${this._ref(schema, temporary)} AS child SET ${level} = ${number} WHERE child.${level} IS NULL AND ${
            selfReferences.map(group => hasParent(group, number)).join(' AND ')}`,
         copy: number => `${copy} WHERE ${level} ${number === undefined ? 'IS NULL' : `= ${number}`}`
      };

      return [
         `CREATE TABLE ${this._ref(schema, temporary)} AS SELECT *${selfReferences.length ? `, NULL::INTEGER AS ${level}` : ''} FROM ${this._ref(schema, table)}`,
         this.dropTable({ schema, table }),
         this.createTableStructure(definition),
         ...(copied.length ? [selfReferences.length ? copyByLevel : copy] : []),
         this.dropTable({ schema, table: temporary }),
         ...this.createTableExtras(definition),
         ...current.triggers.map(trigger => this.createTrigger({ ...trigger, schema, table: name }))
      ];
   }

   duplicateTable (params: { schema: string; table: string }): string {
      return `CREATE TABLE ${this._ref(params.schema, `${params.table}_copy`)} AS SELECT * FROM ${this._ref(params.schema, params.table)}`;
   }

   truncateTable (params: { schema: string; table: string }): string {
      return `TRUNCATE ${this._ref(params.schema, params.table)}`;
   }

   dropTable (params: { schema?: string; table: string }): string {
      return `DROP TABLE ${this._ref(params.schema, params.table)}`;
   }

   createView (params: { schema?: string; name: string; sql: string }): string {
      return `CREATE VIEW ${this._ref(params.schema, params.name)} AS ${params.sql}`;
   }

   dropView (params: { schema: string; view: string }): string {
      return `DROP VIEW ${this._ref(params.schema, params.view)}`;
   }

   createTrigger (params: TriggerDefinition): string {
      const event = Array.isArray(params.event) ? params.event[0] : params.event;
      return `CREATE TRIGGER ${this._q(params.name)} ${params.activation} ${event} ON ${this._ref(params.schema, params.table)} ${params.sql}`;
   }

   /** `UPDATE OF "a", "b"`: the trigger tab edits only the event */
   triggerEvent (event: string, columns: string[]): string {
      return event === 'UPDATE' && columns.length ? `UPDATE OF ${columns.map(column => this._q(column)).join(', ')}` : event;
   }

   dropTrigger (params: { schema: string; table: string; name: string }): string {
      return `DROP TRIGGER ${this._q(params.name)} ON ${this._ref(params.schema, params.table)}`;
   }

   /** `sql` is everything after the name: parameters and definition */
   createMacro (params: { schema?: string; name: string; sql: string }): string {
      return `CREATE MACRO ${this._ref(params.schema, params.name)}${params.sql.trim()}`;
   }

   dropMacro (params: { schema?: string; name: string; isTable: boolean }): string {
      return `DROP MACRO ${params.isTable ? 'TABLE ' : ''}${this._ref(params.schema, params.name)}`;
   }

   commentMacro (params: { schema?: string; name: string; isTable: boolean; comment: string }): string {
      return `COMMENT ON MACRO ${params.isTable ? 'TABLE ' : ''}${this._ref(params.schema, params.name)} IS ${this._commentValue(params.comment)}`;
   }

   createSequence (sequence: SequenceDefinition): string {
      const option = (name: string, value: string) => {
         const number = value?.trim();
         if (!number) return '';
         if (!/^[+-]?\d+$/.test(number)) throw new Error(`"${number}" is not a whole number`);
         return ` ${name} ${number}`;
      };
      return [
         `CREATE SEQUENCE ${this._ref(sequence.schema, sequence.name)}`,
         option('INCREMENT BY', sequence.increment),
         option('MINVALUE', sequence.minValue),
         option('MAXVALUE', sequence.maxValue),
         option('START', sequence.nextValue),
         sequence.cycle ? ' CYCLE' : ''
      ].join('');
   }

   dropSequence (params: { schema?: string; name: string }): string {
      return `DROP SEQUENCE ${this._ref(params.schema, params.name)}`;
   }

   commentSequence (schema: string | undefined, sequence: string, comment: string): string {
      return `COMMENT ON SEQUENCE ${this._ref(schema, sequence)} IS ${this._commentValue(comment)}`;
   }

   /**
    * Sequences can't be altered: the new one takes the place of the old one, which can't be dropped while the
    * default of a column uses it. To run in a transaction.
    */
   rebuildSequence (sequence: SequenceDefinition, oldName: string, users: SequenceUser[]): string[] {
      const column = ({ schema, table, name }: SequenceUser) => `ALTER TABLE ${this._ref(schema, table)} ALTER COLUMN ${this._q(name)}`;
      return [
         ...users.map(user => `${column(user)} DROP DEFAULT`),
         this.dropSequence({ schema: sequence.schema, name: oldName }),
         this.createSequence(sequence),
         ...(sequence.comment ? [this.commentSequence(sequence.schema, sequence.name, sequence.comment)] : []),
         ...users.map(user => `${column(user)} SET DEFAULT ${user.default}`)
      ];
   }

   createSchema (params: { name: string }): string {
      return `CREATE SCHEMA ${this._q(params.name)}`;
   }

   dropSchema (params: { database: string }): string {
      return `DROP SCHEMA ${this._q(params.database)} CASCADE`;
   }
}
