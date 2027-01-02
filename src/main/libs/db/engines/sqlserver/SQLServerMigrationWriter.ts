import { SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';

import { asComments, ColumnChange, MigrationInput, MigrationStatement, MigrationWriter, ObjectWork, riskComments, TableWork, words } from '../../core/MigrationWriter';
import { SQLServerDdl } from './SQLServerDdl';
import { SQLServerDialect } from './SQLServerDialect';
import { moveModule } from './SQLServerParsers';
import { viewIndexesOfText } from './viewIndexes';

const GUARD = 'IF @@TRANCOUNT = 0 SET NOEXEC ON;';
const isBound = (definition: string) => /\bSCHEMABINDING\b/i.test(definition);
const LONGER_TYPE = /^(n?varchar|varbinary)\((\d+|max)\)$/i;

/**
 * Script for SQL Server. In a transaction, in more batches: after an error the ones left do nothing also in the programs that go
 * on with them (sqlcmd, SQL Server Management Studio), as the transaction isn't there anymore.
 */
export class SQLServerMigrationWriter extends MigrationWriter {
   private readonly _ddl = new SQLServerDdl();

   constructor (input: MigrationInput) {
      super(input, new SQLServerDialect());
   }

   // What has to step aside

   /** The old one has another name until every column has the new one */
   protected _replacedTypes () {
      return this._objects.filter(({ type, object, before, after }) => type === 'type' && object && before && after && before.definition !== after.definition).map(({ after }) => after.name);
   }

   protected _isDisturbed ({ before, after }: ColumnChange) {
      return before.type !== after.type || before.nullable !== after.nullable || (before.collation ?? '') !== (after.collation ?? '');
   }

   protected _isReplacedColumn (before: SnapshotColumn, after: SnapshotColumn) {
      return before.generated?.expression !== after.generated?.expression || before.generated?.stored !== after.generated?.stored ||
         (!!after.generated && (before.type !== after.type || before.nullable !== after.nullable));
   }

   /** The server lets a text become longer under an index */
   private _isLonger ({ before, after }: ColumnChange) {
      const [old, wanted] = [before, after].map(({ type }) => LONGER_TYPE.exec(type));
      const size = (value: string) => value.toLowerCase() === 'max' ? Infinity : Number(value);
      return !!old && !!wanted && old[1].toLowerCase() === wanted[1].toLowerCase() && size(wanted[2]) >= size(old[2]) && size(wanted[2]) !== Infinity &&
         before.nullable === after.nullable && (before.collation ?? '') === (after.collation ?? '');
   }

   protected _stepsAside (item: SnapshotIndex | SnapshotCheck, { changed, disturbed, removed }: TableWork) {
      const isKey = 'parts' in item && item.type === 'PRIMARY';
      const harmless = new Set(isKey ? [] : changed.filter(change => !change.isReplaced && this._isLonger(change)).map(({ after }) => this._fold(after.name)));
      const blocking = new Set([...disturbed].filter(name => !harmless.has(name)));
      if (removed.length + blocking.size === 0) return false;
      const names = 'parts' in item ? [...item.parts.map(({ column }) => column).filter(Boolean), ...item.include ?? []].map(name => this._fold(name)) : [];
      const texts = 'parts' in item ? item.where ?? '' : item.clause;
      return [...names, ...this._names(texts).all].some(name => blocking.has(name));
   }

   protected _foreignStepsAside () {
      return false;
   }

   /** A parameter keeps its type too */
   protected _holdsWhatItUses ({ definition, type }: SnapshotObject) {
      if (type === 'trigger') return false;
      if (isBound(definition)) return true;
      const names = ['function', 'procedure'].includes(type) ? this._names(definition).objects : new Set();
      return this._replacedTypes().some(name => names.has(this._fold(name)));
   }

   protected _isReplacedObject ({ type }: SnapshotObject) {
      return type === 'synonym';
   }

   protected _namesToCreate (object: SnapshotObject) {
      return isBound(object.definition) || !['function', 'procedure'].includes(object.type) ? this._names(object.definition).objects : new Set<string>();
   }

   // Objects

   protected _dropObject ({ type, before }: ObjectWork) {
      return [`DROP ${type.toUpperCase()} ${this._ref(before.name)}`];
   }

   protected _writeObject ({ before, after, isReplaced }: ObjectWork): MigrationStatement[] {
      const { type, name, definition, comment, table, properties = {} } = after;
      const isNew = !before || isReplaced;
      const ref = this._ref(name);
      if (type === 'type') {
         return [
            ...(before ? [{ sql: `EXEC sp_rename ${this._str(ref)}, ${this._str(this._oldTypeName(name))}, 'USERDATATYPE'` }] : []),
            { sql: `CREATE TYPE ${ref} ${definition}` }
         ];
      }
      if (type === 'synonym') return [{ sql: `CREATE SYNONYM ${ref} FOR ${definition}` }];
      if (type === 'sequence') {
         if (isNew) return [{ sql: `CREATE SEQUENCE ${ref} ${definition}` }];
         return [{ sql: `ALTER SEQUENCE ${ref} ${definition.replace(/^AS .*? START WITH \S+ /, '')}${/ CYCLE$/.test(definition) ? '' : ' NO CYCLE'}` }];
      }

      const statements: MigrationStatement[] = [];
      if (isNew || before.definition !== definition || (properties.indexes ?? '') !== (before.properties?.indexes ?? '')) {
         statements.push({ sql: this._module(after), isModule: true });
         // A view loses its indexes with every change
         if (properties.indexes) statements.push(...viewIndexesOfText(ref, properties.indexes).map(sql => ({ sql })));
         // The comments are not compared: an index that was there keeps its own
         for (const [index, comment] of Object.entries({ ...after.indexComments, ...before?.indexComments }))
            if (comment && index in (after.indexComments ?? {})) statements.push({ sql: this._ddl.viewIndexComment(this._target.name, name, index, comment) });
      }
      const [wasDisabled, isDisabled] = [before?.properties?.state === 'disabled' && !isReplaced, properties.state === 'disabled'];
      if (type === 'trigger' && wasDisabled !== isDisabled) statements.push({ sql: `${isDisabled ? 'DISABLE' : 'ENABLE'} TRIGGER ${ref} ON ${this._ref(table)}` });
      if ((isNew ? '' : before.comment ?? '') !== (comment ?? '')) statements.push({ sql: this._ddl.comment(this._target.name, name, null, comment ?? '', !isNew, type.toUpperCase()) });
      return statements;
   }

   /** The text of the user, as the one that takes the place of what there is: it keeps its permissions */
   private _module ({ definition, name, table }: SnapshotObject) {
      return moveModule(definition, this._id(this._target.name), { name: this._id(name), table: table && this._id(table) }).trim().replace(/^((?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*)(?:CREATE\s+OR\s+ALTER|CREATE|ALTER)\b/i, '$1CREATE OR ALTER');
   }

   // Constraints and indexes

   private _alter (table: string, action: string) {
      return `ALTER TABLE ${this._ref(table)} ${action}`;
   }

   private _constraint (name: string) {
      return name ? `CONSTRAINT ${this._id(name)} ` : '';
   }

   protected _dropForeign (table: string, { name }: SnapshotForeign) {
      return [this._alter(table, `DROP CONSTRAINT ${this._id(name)}`)];
   }

   protected _addForeign (table: string, foreign: SnapshotForeign) {
      const { name, columns, refSchema, refTable, refColumns, onUpdate, onDelete, extra } = foreign;
      const add = `ADD ${this._constraint(name)}FOREIGN KEY (${this._ids(columns)}) REFERENCES ${this._ref(refTable, refSchema)} (${this._ids(refColumns)}) ON UPDATE ${onUpdate} ON DELETE ${onDelete}`;
      return this._maybeDisabled(table, add, name, extra);
   }

   /** Disabled by its name: the ones of the server are not known, and there is nothing to disable by */
   private _maybeDisabled (table: string, add: string, name: string, extra?: string) {
      if (extra !== 'DISABLED') return [this._alter(table, add)];
      if (!name) this.notes.push(`A constraint of ${table} is disabled in the source: here it's enabled, as its name is given by the server`);
      return [this._alter(table, `WITH NOCHECK ${add}`), ...(name ? [this._alter(table, `NOCHECK CONSTRAINT ${this._id(name)}`)] : [])];
   }

   protected _dropChecks (table: string, checks: SnapshotCheck[]) {
      return checks.map(({ name }) => this._alter(table, `DROP CONSTRAINT ${this._id(name)}`));
   }

   private _addCheck (table: string, { name, clause, extra }: SnapshotCheck) {
      return this._maybeDisabled(table, `ADD ${this._constraint(name)}CHECK (${clause})`, name, extra);
   }

   protected _dropIndexes (table: string, indexes: SnapshotIndex[]) {
      // The clustered one last: the others are written again without it
      return [...indexes].sort((a, b) => Number(this._isClustered(a)) - Number(this._isClustered(b)))
         .map(({ name, isConstraint }) => isConstraint ? this._alter(table, `DROP CONSTRAINT ${this._id(name)}`) : `DROP INDEX ${this._id(name)} ON ${this._ref(table)}`);
   }

   private _isClustered ({ method }: SnapshotIndex) {
      return /^CLUSTERED\b/i.test(method ?? '');
   }

   private _parts ({ parts }: SnapshotIndex) {
      return parts.map(({ column, modifiers }) => words(this._id(column), modifiers)).join(', ');
   }

   private _indexConstraint (index: SnapshotIndex) {
      return `${this._constraint(index.name)}${index.type === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE'} ${index.method} (${this._parts(index)})`;
   }

   private _addIndex (table: string, index: SnapshotIndex) {
      if (index.isConstraint) return [this._alter(table, `ADD ${this._indexConstraint(index)}`)];
      const { name, type, method, include, where, extra } = index;
      const isColumnstore = /COLUMNSTORE/i.test(method ?? '');
      // The columns of a columnstore are read as included ones
      const columns = isColumnstore ? this._ids(include ?? index.parts.map(({ column }) => column)) : this._parts(index);
      return [
         words(
            `CREATE ${type === 'UNIQUE' ? 'UNIQUE ' : ''}${method} INDEX ${this._id(name)} ON ${this._ref(table)}`, !(isColumnstore && this._isClustered(index)) && `(${columns})`,
            !isColumnstore && include?.length && `INCLUDE (${this._ids(include)})`, where && `WHERE ${where}`
         ),
         ...(extra === 'DISABLED' ? [`ALTER INDEX ${this._id(name)} ON ${this._ref(table)} DISABLE`] : [])
      ];
   }

   // Tables

   private _mask (extra = '') {
      return /\bMASKED (.*)$/.exec(extra)?.[1];
   }

   private _column ({ name, type, nullable, default: value, autoIncrement, generated, collation, extra = '' }: SnapshotColumn) {
      if (generated) return words(`${this._id(name)} AS ${generated.expression}`, generated.stored && 'PERSISTED', generated.stored && !nullable && 'NOT NULL');
      const mask = this._mask(extra);
      return words(
         this._id(name), type, this._hasOwnCollation(type) && collation && `COLLATE ${collation}`, /\bSPARSE\b/.test(extra) && 'SPARSE', mask && `MASKED WITH (FUNCTION = ${this._str(mask)})`,
         autoIncrement, nullable ? 'NULL' : 'NOT NULL', /\bROWGUIDCOL\b/.test(extra) && 'ROWGUIDCOL', value !== undefined && `DEFAULT ${value}`
      );
   }

   /** The types of the user have the one of the type */
   private _hasOwnCollation (type: string) {
      return !type.startsWith('[');
   }

   private _comment (table: string, column: string | null, comment: string | undefined, isNew = false) {
      return this._ddl.comment(this._target.name, table, column, comment ?? '', !isNew);
   }

   protected _renameTable (from: string, to: string) {
      return `EXEC sp_rename ${this._str(this._ref(from))}, ${this._str(to)}`;
   }

   protected _renameColumn ({ name }: TableWork, { oldName, after }: ColumnChange) {
      return `EXEC sp_rename ${this._str(`${this._ref(name)}.${this._id(oldName)}`)}, ${this._str(after.name)}, 'COLUMN'`;
   }

   protected _createTable ({ name, columns, indexes, checks, comment }: SnapshotTable) {
      const enabled = checks.filter(({ extra }) => extra !== 'DISABLED');
      const lines = [
         ...columns.map(column => this._column(column)),
         ...indexes.filter(({ isConstraint }) => isConstraint).map(index => this._indexConstraint(index)),
         ...enabled.map(check => `${this._constraint(check.name)}CHECK (${check.clause})`)
      ];
      return [
         `CREATE TABLE ${this._ref(name)} (\n   ${lines.join(',\n   ')}\n)`,
         ...this._sorted(indexes.filter(({ isConstraint }) => !isConstraint)).flatMap(index => this._addIndex(name, index)),
         ...checks.filter(check => !enabled.includes(check)).flatMap(check => this._addCheck(name, check)),
         ...(comment ? [this._comment(name, null, comment, true)] : []),
         ...columns.filter(column => column.comment).map(column => this._comment(name, column.name, column.comment, true))
      ];
   }

   private _sorted (indexes: SnapshotIndex[]) {
      return [...indexes].sort((a, b) => Number(this._isClustered(b)) - Number(this._isClustered(a)));
   }

   /** Its name was given by the server: it's looked for there */
   private _dropDefault (table: string, column: string) {
      return 'DECLARE @sql nvarchar(max) = (\n' +
         `   SELECT ${this._str(`ALTER TABLE ${this._ref(table)} DROP CONSTRAINT `)} + QUOTENAME(d.name) FROM sys.default_constraints d\n` +
         '   JOIN sys.columns c ON c.object_id = d.parent_object_id AND c.column_id = d.parent_column_id\n' +
         `   WHERE d.parent_object_id = OBJECT_ID(${this._str(this._ref(table))}) AND c.name = ${this._str(column)}\n);\nEXEC (@sql)`;
   }

   private _changeColumn (table: string, change: ColumnChange): MigrationStatement[] {
      const { before, after, isRetyped } = change;
      const name = this._id(after.name);
      const risks = this._riskOf(change, table);
      const statements: MigrationStatement[] = [];
      const add = (sql: string, isRisky = false) => statements.push({ sql, risks: isRisky ? risks : [] });

      const isDisturbed = isRetyped || this._isDisturbed(change);
      const hasNewDefault = before.default !== after.default;
      if (before.default !== undefined && (isDisturbed || hasNewDefault)) add(this._dropDefault(table, after.name));
      if (isDisturbed) add(this._alter(table, words(`ALTER COLUMN ${name} ${after.type}`, this._hasOwnCollation(after.type) && after.collation && `COLLATE ${after.collation}`, after.nullable ? 'NULL' : 'NOT NULL')), true);
      if (after.default !== undefined && (isDisturbed || hasNewDefault)) add(this._alter(table, `ADD DEFAULT ${after.default} FOR ${name}`));

      const [old, wanted] = [before.extra ?? '', after.extra ?? ''];
      for (const attribute of ['SPARSE', 'ROWGUIDCOL']) {
         const [had, has] = [old, wanted].map(extra => new RegExp(`\\b${attribute}\\b`).test(extra));
         if (had !== has) add(this._alter(table, `ALTER COLUMN ${name} ${has ? 'ADD' : 'DROP'} ${attribute}`));
      }
      if (this._mask(old) !== this._mask(wanted))
         add(this._alter(table, `ALTER COLUMN ${name} ${this._mask(wanted) ? `ADD MASKED WITH (FUNCTION = ${this._str(this._mask(wanted))})` : 'DROP MASKED'}`));
      if ((before.comment ?? '') !== (after.comment ?? '')) add(this._comment(table, after.name, after.comment));
      return statements;
   }

   protected _alterTable (work: TableWork): MigrationStatement[] {
      const { name, added, changed, addIndexes, addChecks, properties, risks } = work;
      const statements: MigrationStatement[] = [];
      const add = (list: string[], more: Partial<MigrationStatement> = {}) => statements.push(...list.map(sql => ({ sql, ...more })));

      const replaced = changed.filter(({ isReplaced }) => isReplaced);
      for (const { before } of replaced.filter(change => !change.before.generated)) {
         if (before.default !== undefined) add([this._dropDefault(name, before.name)]);
         add([this._alter(name, `DROP COLUMN ${this._id(before.name)}`)]);
      }
      for (const item of added) {
         const { column, fill } = item;
         add([this._alter(name, `ADD ${this._column(fill ? { ...column, nullable: true } : column)}`)], { risks: this._addedRisks([item], name) });
         if (fill) {
            add([this._fillStatement(name, item)]);
            add([this._alter(name, words(`ALTER COLUMN ${this._id(column.name)} ${column.type}`, this._hasOwnCollation(column.type) && column.collation && `COLLATE ${column.collation}`, 'NOT NULL'))]);
         }
         if (column.comment) add([this._comment(name, column.name, column.comment, true)]);
      }
      for (const change of changed.filter(({ isReplaced }) => !isReplaced)) statements.push(...this._changeColumn(name, change));
      for (const change of replaced) {
         add([this._alter(name, `ADD ${this._column(change.after)}`)], { risks: this._riskOf(change, name) });
         if (change.after.comment) add([this._comment(name, change.after.name, change.after.comment, true)]);
      }
      for (const index of this._sorted(addIndexes)) add(this._addIndex(name, index), { risks: risks.has(index) ? [risks.get(index)] : [] });
      for (const check of addChecks) add(this._addCheck(name, check), { risks: risks.has(check) ? [risks.get(check)] : [] });
      const comment = properties.find(property => property.name === 'comment');
      if (comment) add([this._comment(name, null, comment.source ?? '')]);
      return statements;
   }

   protected _dropColumns (name: string, removed: TableWork['removed']): MigrationStatement[] {
      return removed.flatMap(({ column, change }) => [
         ...(column.default === undefined ? [] : [{ sql: this._dropDefault(name, column.name) }]),
         { sql: this._alter(name, `DROP COLUMN ${this._id(column.name)}`), risks: this._riskOf({ change, after: column }, name) }
      ]);
   }

   protected _last () {
      return this._replacedTypes().map((name): MigrationStatement => ({ sql: `DROP TYPE ${this._ref(this._oldTypeName(name))}` }));
   }

   // Script

   script (comments: string[]) {
      const { statements } = this;
      const batches = [
         `${asComments([...comments, ...this.notes])}\n\nSET QUOTED_IDENTIFIER, ANSI_NULLS, ANSI_PADDING, ANSI_WARNINGS, ARITHABORT, CONCAT_NULL_YIELDS_NULL, XACT_ABORT ON;\nSET NUMERIC_ROUNDABORT OFF;`,
         'BEGIN TRANSACTION;',
         ...statements.flatMap(statement => {
            const text = `${riskComments(statement)}${statement.sql}${statement.isModule ? '' : ';'}`;
            return statement.isModule ? [GUARD, text] : [`${GUARD}\n${text}`];
         }),
         'IF @@TRANCOUNT > 0 COMMIT TRANSACTION;',
         'SET NOEXEC OFF;'
      ];
      return batches.join('\nGO\n\n') + '\nGO\n';
   }
}
