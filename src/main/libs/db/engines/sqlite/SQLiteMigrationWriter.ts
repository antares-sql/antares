import { SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';

import { asComments, ColumnChange, MigrationInput, MigrationStatement, MigrationWriter, ObjectWork, riskComments, TableWork, words } from '../../core/MigrationWriter';
import { SQLiteDialect } from './SQLiteDialect';

/** Any other default is an expression: it needs the parentheses, that SQLite doesn't give back */
const CONSTANT = /^(?:[+-]?\s*[\w.]+|x?'(?:[^']|'')*'|"(?:[^"]|"")*")$/i;
/** SQLite normalises only the start of the text of an object: the name is as the user wrote it */
const HEADER = /^\s*CREATE\s+(VIEW|TRIGGER)\s+(?:"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|[^\s("`[]+)/i;
const CHECK_TABLE = 'temp."Antares_check"';

/** A comment at the end of the text would hide the parenthesis */
const inParentheses = (text: string) => `(${text}${text.includes('--') ? '\n' : ''})`;

/**
 * Script for SQLite, in a transaction. ALTER TABLE does very little there: for the rest the table is created again with
 * another name, gets the rows and takes the place of the old one (https://www.sqlite.org/lang_altertable.html#otheralter).
 */
export class SQLiteMigrationWriter extends MigrationWriter {
   protected readonly _rebuildsGenerated = 'never';
   /** RENAME changes everything that uses the name */
   protected readonly _holdsRenamed = false;

   constructor (input: MigrationInput) {
      super(input, new SQLiteDialect());
   }

   // What has to step aside: only the triggers of the tables created again

   protected _isDisturbed () {
      return false;
   }

   protected _isReplacedColumn () {
      return false;
   }

   protected _stepsAside () {
      return false;
   }

   protected _foreignStepsAside () {
      return false;
   }

   protected _holdsWhatItUses () {
      return false;
   }

   protected _isReplacedObject () {
      return true;
   }

   protected _isRebuilt (work: TableWork) {
      const { before, added, changed, removed, dropIndexes, addIndexes, dropChecks, addChecks, dropForeigns, addForeigns, properties } = work;
      if (dropChecks.length || addChecks.length || dropForeigns.length || addForeigns.length || properties.length) return true;
      if ([...dropIndexes, ...addIndexes].some(({ isConstraint }) => isConstraint)) return true;
      if (changed.some(({ change }) => change?.properties.some(({ name }) => name !== 'name'))) return true;
      if (added.some(({ column, fill }) => fill || !this._canBeAdded(column))) return true;
      if (!removed.length) return false;
      // Anything that can use them, but the indexes that are dropped before
      return before.checks.length > 0 || before.foreigns.length > 0 || before.columns.some(({ generated }) => generated) ||
         before.indexes.some(index => !dropIndexes.includes(index) && (index.where || index.parts.some(({ column }) => !column || removed.some(other => other.column.name === column))));
   }

   private _canBeAdded ({ nullable, default: value, generated, autoIncrement }: SnapshotColumn) {
      if (autoIncrement || generated?.stored || (generated && !nullable)) return false;
      if (value === undefined || /^null$/i.test(value)) return nullable;
      return CONSTANT.test(value) && !/^current_/i.test(value);
   }

   protected _isTouched (work: TableWork) {
      return super._isTouched(work) || this._isRebuilt(work);
   }

   // Objects

   protected _dropObject ({ type, before }: ObjectWork) {
      return [`DROP ${type.toUpperCase()} ${this._ref(before.name)}`];
   }

   protected _writeObject ({ after }: ObjectWork): MigrationStatement[] {
      const { name, definition }: SnapshotObject = after;
      return [{ sql: definition.trim().replace(HEADER, (_header, type: string) => `CREATE ${type.toUpperCase()} ${this._ref(name)}`), isModule: true }];
   }

   // Constraints and indexes

   /** Written with the table */
   protected _dropForeign (): string[] {
      return [];
   }

   protected _addForeign (): string[] {
      return [];
   }

   protected _dropChecks (): string[] {
      return [];
   }

   /** The ones of a table created again go away with the old one */
   protected _dropIndexes (_table: string, indexes: SnapshotIndex[], work: TableWork) {
      return this._isRebuilt(work) ? [] : indexes.map(({ name }) => `DROP INDEX ${this._ref(name)}`);
   }

   private _parts ({ parts }: SnapshotIndex) {
      return parts.map(({ column, expression, modifiers }) => words(column === undefined ? expression : this._id(column), modifiers)).join(', ');
   }

   private _createIndex (table: string, index: SnapshotIndex) {
      return words(`CREATE ${index.type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX ${this._ref(index.name)} ON ${this._id(table)} (${this._parts(index)})`, index.where && `WHERE ${index.where}`);
   }

   private _foreign ({ columns, refTable, refColumns, onUpdate, onDelete, extra }: SnapshotForeign) {
      return words(
         `FOREIGN KEY (${this._ids(columns)}) REFERENCES ${this._id(refTable)}`, refColumns.length && `(${this._ids(refColumns)})`,
         onUpdate !== 'NO ACTION' && `ON UPDATE ${onUpdate}`, onDelete !== 'NO ACTION' && `ON DELETE ${onDelete}`, extra
      );
   }

   private _check ({ name, clause }: SnapshotCheck) {
      return words(name && `CONSTRAINT ${this._id(name)}`, `CHECK ${inParentheses(clause)}`);
   }

   // Tables

   private _column ({ name, type, nullable, default: value, autoIncrement, generated, collation, extra }: SnapshotColumn) {
      return words(
         this._id(name), type, autoIncrement && 'PRIMARY KEY AUTOINCREMENT', !nullable && (extra || 'NOT NULL'),
         value !== undefined && `DEFAULT ${CONSTANT.test(value) ? value : inParentheses(value)}`, collation && `COLLATE ${this._id(collation)}`,
         generated && `GENERATED ALWAYS AS ${inParentheses(generated.expression)} ${generated.stored ? 'STORED' : 'VIRTUAL'}`
      );
   }

   private _tableSql ({ columns, indexes, foreigns, checks, properties = {} }: SnapshotTable, name: string) {
      const isNumbered = columns.some(({ autoIncrement }) => autoIncrement);
      const lines = [
         ...columns.map(column => this._column(column)),
         ...indexes.filter(({ isConstraint, type }) => isConstraint && !(type === 'PRIMARY' && isNumbered))
            .map(index => words(`${index.type === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE'} (${this._parts(index)})`, index.extra)),
         ...foreigns.map(foreign => this._foreign(foreign)),
         ...checks.map(check => this._check(check))
      ];
      const options = [properties.withoutRowid && 'WITHOUT ROWID', properties.strict && 'STRICT'].filter(Boolean).join(', ');
      return words(`CREATE TABLE ${this._ref(name)} (\n   ${lines.join(',\n   ')}\n)`, options);
   }

   protected _createTable (table: SnapshotTable) {
      return [this._tableSql(table, table.name), ...table.indexes.filter(({ isConstraint }) => !isConstraint).map(index => this._createIndex(table.name, index))];
   }

   protected _renameTable (from: string, to: string) {
      return `ALTER TABLE ${this._ref(from)} RENAME TO ${this._id(to)}`;
   }

   /** After the changes of name of the user, that everything follows: the ones of the new tables must not touch the views and the foreign keys */
   protected _renameStatements () {
      return [...super._renameStatements(), ...(this._hasRebuilt() ? [{ sql: 'PRAGMA legacy_alter_table = ON' }] : [])];
   }

   private _hasRebuilt () {
      return this._tables.some(work => this._isRebuilt(work));
   }

   protected _renameColumn ({ name }: TableWork, { oldName, after }: ColumnChange) {
      return `ALTER TABLE ${this._ref(name)} RENAME COLUMN ${this._id(oldName)} TO ${this._id(after.name)}`;
   }

   protected _alterTable (work: TableWork): MigrationStatement[] {
      if (this._isRebuilt(work)) return this._rebuildTable(work);
      const { name, added, addIndexes, risks } = work;
      return [
         ...added.map(({ column }) => ({ sql: `ALTER TABLE ${this._ref(name)} ADD COLUMN ${this._column(column)}` })),
         ...addIndexes.map((index): MigrationStatement => ({ sql: this._createIndex(name, index), risks: risks.has(index) ? [risks.get(index)] : [] }))
      ];
   }

   private _rebuildTable (work: TableWork): MigrationStatement[] {
      const { name, before, added, changed, removed, addIndexes, addChecks, risks } = work;
      const table = this._finalTable(work);
      const temporary = this._temporaryName(name);
      const copied = table.columns.filter(({ name: column, generated }) => !generated && !added.some(item => item.column.name === column && !item.fill));
      const values = copied.map(({ name: column }) => (added.find(item => item.column.name === column)?.fill as { value: string } | undefined)?.value ?? this._id(column));
      const isNumbered = [before, table].every(({ columns }) => columns.some(({ autoIncrement }) => autoIncrement));
      const riskOf = (items: object[]) => items.map(item => risks.get(item as SnapshotIndex)).filter(Boolean);
      const sequence = `${this._id(this._target.name)}.sqlite_sequence`;
      return [
         { sql: this._tableSql(table, temporary) },
         ...(copied.length
            ? [{
               sql: `INSERT INTO ${this._ref(temporary)} (${this._ids(copied.map(column => column.name))})\nSELECT ${values.join(', ')} FROM ${this._ref(name)}`,
               risks: [
                  ...this._addedRisks(added, name), ...changed.flatMap(change => this._riskOf(change, name)), ...removed.flatMap(({ change, column }) => this._riskOf({ change, after: column }, name)),
                  ...riskOf([...addIndexes.filter(({ isConstraint }) => isConstraint), ...addChecks])
               ]
            }]
            : []),
         ...(isNumbered
            ? [
               { sql: `DELETE FROM ${sequence} WHERE name = ${this._str(temporary)}` },
               { sql: `INSERT INTO ${sequence} (name, seq) SELECT ${this._str(temporary)}, seq FROM ${sequence} WHERE name = ${this._str(name)}` }
            ]
            : []),
         { sql: `DROP TABLE ${this._ref(name)}` },
         { sql: `ALTER TABLE ${this._ref(temporary)} RENAME TO ${this._id(name)}` },
         ...table.indexes.filter(({ isConstraint }) => !isConstraint).map((index): MigrationStatement => ({ sql: this._createIndex(name, index), risks: riskOf([index]) }))
      ];
   }

   private _temporaryName (table: string) {
      const taken = new Set([...this._target.tables, ...this._target.objects, ...this._source.tables, ...this._source.objects].map(({ name }) => this._fold(name)));
      const wanted = `Antares_new_${table}`;
      let name = wanted;
      for (let i = 2; taken.has(this._fold(name)); i++) name = `${wanted}_${i}`;
      return name;
   }

   protected _dropColumns (name: string, removed: TableWork['removed']): MigrationStatement[] {
      if (this._isRebuilt(this._tables.find(work => work.name === name))) return [];
      return removed.map(({ column, change }) => ({ sql: `ALTER TABLE ${this._ref(name)} DROP COLUMN ${this._id(column.name)}`, risks: this._riskOf({ change, after: column }, name) }));
   }

   // Checks: SQLite has none for the foreign keys while they are off, and `sqlite3` goes on after an error

   /** Whether the server can look for the rows of a table that refer to missing ones: the columns must be a key of the other table */
   private _areForeignsChecked (table: SnapshotTable, tables: SnapshotTable[]) {
      const key = (names: string[]) => names.map(name => this._fold(name)).sort().join('\0');
      return table.foreigns.every(({ refTable, refColumns }) => tables.some(other => this._fold(other.name) === this._fold(refTable) &&
         other.indexes.some(({ type, where, parts }) => type !== 'INDEX' && !where && key(parts.map(({ column }) => column ?? '')) === key(refColumns))));
   }

   private _checkedTables () {
      const rebuilt = new Set(this._tables.filter(work => this._isRebuilt(work)).map(({ name }) => this._fold(name)));
      const after = [...this._tables.map(work => this._finalTable(work)), ...this._newTables.map(({ table }) => table)];
      const before = [...this._tables.map(work => work.before), ...this._droppedTables.map(({ table }) => table)];
      return this._tables.flatMap(work => {
         const table = after.find(({ name }) => name === work.name);
         if (!rebuilt.has(this._fold(work.name)) && !table.foreigns.some(({ refTable }) => rebuilt.has(this._fold(refTable)))) return [];
         return [{ work, hasForeigns: table.foreigns.length > 0 && this._areForeignsChecked(table, after), hadForeigns: work.before.foreigns.length > 0 && this._areForeignsChecked(work.before, before) }];
      });
   }

   private _orphans (table: string) {
      return `(SELECT count(*) FROM pragma_foreign_key_check(${this._str(table)}, ${this._str(this._target.name)}))`;
   }

   protected _first (): MigrationStatement[] {
      const checked = this._checkedTables();
      if (!checked.length) return [];
      return [
         { sql: 'CREATE TEMP TABLE "Antares_check" (name TEXT, "rows" INTEGER, orphans INTEGER, failed TEXT, CONSTRAINT "some rows are lost, or refer to others that don\'t exist" CHECK (failed IS NULL))' },
         ...checked.map(({ work: { name, oldName }, hadForeigns }) => ({
            sql: `INSERT INTO ${CHECK_TABLE} (name, "rows", orphans) VALUES (${this._str(name)}, (SELECT count(*) FROM ${this._ref(oldName)}), ${hadForeigns ? this._orphans(oldName) : 0})`
         }))
      ];
   }

   /** An error stops the script in Antares, not in the other programs: a table without its rows is seen here, and nothing is changed */
   protected _last (): MigrationStatement[] {
      const checked = this._checkedTables();
      if (!checked.length) return [];
      return [
         { sql: 'PRAGMA legacy_alter_table = OFF' },
         ...checked.map(({ work: { name }, hasForeigns }) => ({
            sql: words(`DELETE FROM ${CHECK_TABLE} WHERE name = ${this._str(name)} AND "rows" <= (SELECT count(*) FROM ${this._ref(name)})`, hasForeigns && `AND orphans >= ${this._orphans(name)}`)
         })),
         { sql: `UPDATE OR ROLLBACK ${CHECK_TABLE} SET failed = name` },
         { sql: `DROP TABLE ${CHECK_TABLE}` }
      ];
   }

   // Script

   /** Views and triggers have no permissions */
   protected _noteReplaced () {
      this.notes.push('Outside Antares, run it with: sqlite3 -bail <database> ".read <file>"');
   }

   script (comments: string[]) {
      const { statements } = this;
      return [
         asComments([...comments, ...this.notes]),
         'PRAGMA foreign_keys = OFF;\nBEGIN IMMEDIATE;',
         ...statements.map(statement => `${riskComments(statement)}${statement.sql};`),
         'COMMIT;\nPRAGMA foreign_keys = ON;'
      ].join('\n\n') + '\n';
   }
}
