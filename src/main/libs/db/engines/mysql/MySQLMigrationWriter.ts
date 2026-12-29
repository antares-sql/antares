import { ClientCode } from 'common/interfaces/antares';
import { SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';

import { asComments, ColumnChange, MigrationInput, MigrationStatement, MigrationWriter, ObjectWork, riskComments, TableWork, words } from '../../core/MigrationWriter';
import { MariaDBDialect, MySQLDialect } from './MySQLDialect';

const EVENT_STATES: Record<string, string> = { ENABLED: 'ENABLE', DISABLED: 'DISABLE' };
/** They can't have a constant as default, only an expression */
const LONG_TYPE = /^(?:tiny|medium|long)?(?:text|blob)\b|^(?:json|geometry|point|linestring|polygon|multi\w+|geom\w+)\b/i;
const CONSTANT = /^(?:'(?:[^'\\]|\\.|'')*'|b'[01]*'|[+-]?[\d.]+(?:e[+-]?\d+)?|null|(?:current_timestamp|now|localtimestamp|localtime)(?:\(\d*\))?)$/is;
/** Only one of the two has them */
const OWN_COLLATION = /_0900_|uca1400/i;

/** Script for MySQL and MariaDB, where every statement is final: all the changes of a table are in one ALTER TABLE */
export class MySQLMigrationWriter extends MigrationWriter {
   protected readonly _rebuildsGenerated: 'renamed' | 'never';
   private readonly _isMaria: boolean;

   constructor (input: MigrationInput) {
      super(input, input.target.client === 'maria' ? new MariaDBDialect() : new MySQLDialect());
      this._isMaria = input.target.client === 'maria';
      this._rebuildsGenerated = this._isMaria ? 'never' : 'renamed';
   }

   // What has to step aside

   protected _isDisturbed ({ before, after }: ColumnChange) {
      return before.type !== after.type || (before.charset ?? '') !== (after.charset ?? '') || (before.collation ?? '') !== (after.collation ?? '');
   }

   protected _isReplacedColumn (before: SnapshotColumn, after: SnapshotColumn) {
      return !!after.generated && (!before.generated || before.generated.stored !== after.generated.stored);
   }

   /** InnoDB needs an index on the columns of the key: it can't go away before */
   protected _foreignStepsAside ({ columns, refColumns, refTable }: SnapshotForeign, { name, dropIndexes }: TableWork) {
      const startsWith = ({ parts }: SnapshotIndex, names: string[]) => names.every((column, i) => this._fold(parts[i]?.column ?? '') === this._fold(column));
      return dropIndexes.some(index => startsWith(index, columns) || (this._fold(refTable) === this._fold(name) && startsWith(index, refColumns)));
   }

   /** The server follows the changes of a column in its indexes and checks */
   protected _stepsAside () {
      return false;
   }

   protected _holdsWhatItUses () {
      return false;
   }

   protected _isReplacedObject ({ type }: SnapshotObject) {
      return !['view', 'sequence'].includes(type);
   }

   // Objects

   protected _dropObject ({ type, before }: ObjectWork) {
      return [`DROP ${type === 'scheduler' ? 'EVENT' : type.toUpperCase()} ${this._ref(before.name)}`];
   }

   protected _writeObject ({ before, after }: ObjectWork): MigrationStatement[] {
      return [{ sql: this._objectSql(before, after), isModule: true }];
   }

   private _objectSql (before: SnapshotObject | undefined, { type, name, table, definition, definer, comment, properties = {} }: SnapshotObject) {
      const ref = this._ref(name);
      const [user, host] = definer ? [definer.slice(0, definer.lastIndexOf('@')), definer.slice(definer.lastIndexOf('@') + 1)] : [];
      const create = words('CREATE', type === 'view' && before && 'OR REPLACE', definer && `DEFINER=${this._id(user)}@${this._id(host)}`);
      const security = properties.security && `SQL SECURITY ${properties.security}`;
      const note = comment && `COMMENT ${this._str(comment)}`;
      const [first, rest] = [definition.slice(0, definition.indexOf('\n')), definition.slice(definition.indexOf('\n') + 1)];
      switch (type) {
         case 'view': return words(create, security, `VIEW ${ref} AS`, definition, properties.checkOption && `WITH ${properties.checkOption} CHECK OPTION`);
         case 'trigger': return `${create} TRIGGER ${ref} ${first.replace(/ FOR EACH ROW$/, '')} ON ${this._ref(table)} FOR EACH ROW\n${rest}`;
         case 'scheduler': return words(create, `EVENT ${ref} ON SCHEDULE ${first}`, EVENT_STATES[properties.state] ?? 'DISABLE ON SLAVE', note) + `\n${rest}`;
         case 'sequence': return `${before ? 'ALTER' : 'CREATE'} SEQUENCE ${ref} ${before ? definition.replace(/\s*\bENGINE\s*=\s*\w+/i, '') : definition}`;
         default: return `${create} ${type.toUpperCase()} ${ref} ${words(first, security, note)}\n${rest}`;
      }
   }

   // Constraints and indexes

   private _alter (table: string, actions: string[]) {
      return `ALTER TABLE ${this._ref(table)}${actions.length > 1 ? `\n   ${actions.join(',\n   ')}` : ` ${actions[0]}`}`;
   }

   private _constraint (name: string) {
      return name ? `CONSTRAINT ${this._id(name)} ` : '';
   }

   protected _dropForeign (table: string, { name }: SnapshotForeign) {
      return [this._alter(table, [`DROP FOREIGN KEY ${this._id(name)}`])];
   }

   protected _addForeign (table: string, { name, columns, refSchema, refTable, refColumns, onUpdate, onDelete }: SnapshotForeign) {
      return [this._alter(table, [
         `ADD ${this._constraint(name)}FOREIGN KEY (${this._ids(columns)}) REFERENCES ${this._ref(refTable, refSchema)} (${this._ids(refColumns)}) ON UPDATE ${onUpdate} ON DELETE ${onDelete}`
      ])];
   }

   /** A check of MariaDB written with its column belongs to it: only a new definition of the column changes it */
   private _isColumnCheck ({ name, isGeneratedName: isOfColumn }: SnapshotCheck, columns: SnapshotColumn[]) {
      return this._isMaria && !!isOfColumn && columns.some(column => column.name === name);
   }

   protected _dropChecks (table: string, checks: SnapshotCheck[], work: TableWork) {
      const dropped = checks.filter(check => !this._isColumnCheck(check, work.before.columns));
      return dropped.length ? [this._alter(table, dropped.map(({ name }) => `DROP ${this._isMaria ? 'CONSTRAINT' : 'CHECK'} ${this._id(name)}`))] : [];
   }

   private _check ({ name, clause, extra }: SnapshotCheck) {
      return words(`${this._constraint(name)}CHECK (${clause})`, extra);
   }

   /** With the other changes: a numbered column can never be without its key */
   protected _dropIndexes (table: string, indexes: SnapshotIndex[], work: TableWork) {
      const first = this._indexesDroppedFirst(indexes, work);
      return first.length ? [this._alter(table, first.map(index => this._dropIndex(index)))] : [];
   }

   /** On a computed column that goes away before the other changes */
   private _indexesDroppedFirst (indexes: SnapshotIndex[], work: TableWork) {
      const names = [...work.removed.map(({ column }) => column), ...work.changed.filter(({ isReplaced }) => isReplaced).map(({ before }) => before)]
         .filter(column => this._isDroppedFirst(column, work)).map(({ name }) => this._fold(name));
      return indexes.filter(({ parts }) => parts.some(({ column, expression }) => column === undefined ? [...this._names(expression ?? '').all].some(name => names.includes(name)) : names.includes(this._fold(column))));
   }

   private _dropIndex ({ type, name }: SnapshotIndex) {
      return type === 'PRIMARY' ? 'DROP PRIMARY KEY' : `DROP INDEX ${this._id(name)}`;
   }

   private _index ({ name, type, parts, method = '', extra, comment }: SnapshotIndex) {
      const list = parts.map(({ column, expression, prefix, modifiers }) => words(`${column === undefined ? `(${expression})` : this._id(column)}${prefix ? `(${prefix})` : ''}`, modifiers)).join(', ');
      const isSpecial = !['BTREE', 'HASH', ''].includes(method.toUpperCase());
      const kind = type === 'PRIMARY' ? 'PRIMARY KEY' : isSpecial ? `${method.toUpperCase() === 'RTREE' ? 'SPATIAL' : method.toUpperCase()} INDEX` : type === 'UNIQUE' ? 'UNIQUE INDEX' : 'INDEX';
      return words(
         kind, type !== 'PRIMARY' && name && this._id(name), `(${list})`, method.toUpperCase() === 'HASH' && 'USING HASH', comment && `COMMENT ${this._str(comment)}`,
         extra && (this._isMaria ? 'IGNORED' : 'INVISIBLE')
      );
   }

   // Tables

   /** A collation of the other server doesn't exist here: the default one of the character set takes its place */
   private _collation ({ charset, collation }: Pick<SnapshotColumn, 'charset' | 'collation'>) {
      const isForeign = (this._source.client as ClientCode) !== this._target.client && OWN_COLLATION.test(collation ?? '');
      const isKnown = isForeign && [...this._target.tables.flatMap(({ columns, options }) => [...columns.map(column => column.collation), options?.collation])].includes(collation);
      if (isForeign && !isKnown) {
         const note = `The collation ${collation} is only in ${this._isMaria ? 'MySQL' : 'MariaDB'}: the default one of its character set is used`;
         if (!this.notes.includes(note)) this.notes.push(note);
         return words(`CHARACTER SET ${charset ?? collation.split('_')[0]}`);
      }
      return words(charset && `CHARACTER SET ${charset}`, collation && `COLLATE ${collation}`);
   }

   private _column (column: SnapshotColumn, check?: SnapshotCheck) {
      const { name, type, nullable, default: value, autoIncrement, generated, onUpdate, comment, extra } = column;
      const hasConstant = value !== undefined && CONSTANT.test(value) && !(LONG_TYPE.test(type) && !this._isMaria && !/^null$/i.test(value));
      return words(
         this._id(name),
         type,
         (column.charset || column.collation) && !/^json$/i.test(type) && this._collation(column),
         generated && `GENERATED ALWAYS AS (${generated.expression}) ${generated.stored ? 'STORED' : 'VIRTUAL'}`,
         !(generated && this._isMaria) && (nullable ? 'NULL' : 'NOT NULL'),
         !generated && value !== undefined && `DEFAULT ${hasConstant ? value : `(${value})`}`,
         onUpdate && `ON UPDATE ${onUpdate}`,
         autoIncrement,
         extra,
         comment && `COMMENT ${this._str(comment)}`,
         check && `CHECK (${check.clause})`
      );
   }

   private _options ({ options = {}, comment }: Pick<SnapshotTable, 'options' | 'comment'>) {
      return words(
         options.engine && `ENGINE=${options.engine}`,
         options.collation && this._collation({ charset: options.collation.split('_')[0], collation: options.collation }).replace('CHARACTER SET ', 'CHARACTER SET=').replace('COLLATE ', 'COLLATE='),
         options.rowFormat && `ROW_FORMAT=${options.rowFormat}`,
         options.createOptions,
         comment && `COMMENT=${this._str(comment)}`
      );
   }

   protected _createTable (table: SnapshotTable) {
      const lines = [...table.columns.map(column => this._column(column)), ...table.indexes.map(index => this._index(index)), ...table.checks.map(check => this._check(check))];
      return [words(`CREATE TABLE ${this._ref(table.name)} (\n   ${lines.join(',\n   ')}\n)`, this._options(table), table.properties?.versioning && 'WITH SYSTEM VERSIONING')];
   }

   protected _renameTable (from: string, to: string) {
      return `RENAME TABLE ${this._ref(from)} TO ${this._ref(to)}`;
   }

   /** With the definition it has: RENAME COLUMN is only in the newest versions */
   protected _renameColumn (work: TableWork, { before, oldName, after }: ColumnChange) {
      return this._alter(work.name, [`CHANGE COLUMN ${this._id(oldName)} ${this._column({ ...before, name: after.name }, this._keptCheck(work, after.name))}`]);
   }

   private _keptCheck ({ before, dropChecks }: TableWork, column: string) {
      return before.checks.find(check => check.name === column && this._isColumnCheck(check, before.columns) && !dropChecks.includes(check));
   }

   /** The index that the server made for a foreign key goes away with it, if the source doesn't have one */
   private _indexesOfForeigns ({ before, source, dropForeigns, addForeigns, dropIndexes }: TableWork) {
      const columnsOf = ({ parts }: SnapshotIndex) => parts.map(({ column }) => this._fold(column ?? '')).join();
      return dropForeigns.flatMap(foreign => {
         const columns = foreign.columns.map(name => this._fold(name)).join();
         const isNeeded = [...addForeigns, ...before.foreigns.filter(other => !dropForeigns.includes(other))].some(other => other.columns.map(name => this._fold(name)).join() === columns);
         const isInSource = source.indexes.some(index => index.type === 'INDEX' && columnsOf(index) === columns);
         const index = before.indexes.find(item => item.type === 'INDEX' && item.name === foreign.name && columnsOf(item) === columns);
         return index && !isNeeded && !isInSource && !dropIndexes.includes(index) ? [index] : [];
      });
   }

   protected _isTouched (work: TableWork) {
      return super._isTouched(work) || this._indexesOfForeigns(work).length > 0;
   }

   /** Where a column goes, to have the order of the source: after the one before it */
   private _position ({ before, source, removed, added }: TableWork, name: string) {
      const present = new Set([...before.columns.filter(column => !removed.some(other => other.column.name === column.name)), ...added.map(({ column }) => column)].map(column => this._fold(column.name)));
      const names = source.columns.map(column => column.name);
      const index = names.findIndex(other => this._fold(other) === this._fold(name));
      const previous = names.slice(0, index).reverse().find(other => present.has(this._fold(other)));
      return previous ? ` AFTER ${this._id(previous)}` : ' FIRST';
   }

   protected _alterTable (work: TableWork): MigrationStatement[] {
      const { name, before, source, added, changed, dropIndexes, addIndexes, dropChecks, addChecks, properties, risks } = work;
      const statements: MigrationStatement[] = [];
      const filled = added.filter(({ fill }) => fill);
      if (filled.length) {
         // A numbered column has always a value of its own
         statements.push({ sql: this._alter(name, filled.map(({ column }) => `ADD COLUMN ${this._column({ ...column, nullable: true })}${this._position(work, column.name)}`)) });
         statements.push(...filled.map(column => ({ sql: this._fillStatement(name, column) })));
      }

      const hasNewOrder = properties.some(property => property.name === 'columnOrder');
      const position = (column: string) => hasNewOrder ? this._position(work, column) : '';
      const definitions = new Map<string, string[]>();
      const modify = (column: SnapshotColumn) => `MODIFY COLUMN ${this._column(column, this._keptCheck(work, column.name))}${position(column.name)}`;
      for (const { column, fill } of added) {
         if (!fill) definitions.set(column.name, [`ADD COLUMN ${this._column(column)}${this._position(work, column.name)}`]);
         else if (!column.nullable) definitions.set(column.name, [modify(column)]);
      }
      const isOnlyRenamed = ({ change, oldName, after }: ColumnChange) => oldName !== after.name && change?.properties.length === 1;
      for (const change of changed.filter(item => !isOnlyRenamed(item))) {
         const { before: old, after, isReplaced } = change;
         definitions.set(after.name, isReplaced
            ? [...(this._isDroppedFirst(old, work) ? [] : [`DROP COLUMN ${this._id(after.name)}`]), `ADD COLUMN ${this._column(after)}${this._position(work, after.name)}`]
            : [modify(after)]);
      }
      for (const check of dropChecks.filter(item => this._isColumnCheck(item, before.columns)))
         if (!definitions.has(check.name)) definitions.set(check.name, [modify(before.columns.find(column => column.name === check.name))]);
      if (hasNewOrder)
         for (const column of before.columns) if (!definitions.has(column.name) && !work.removed.some(({ column: other }) => other.name === column.name)) definitions.set(column.name, [modify(column)]);

      // Each column goes after one that is already in its place
      const order = (column: string) => {
         const index = source.columns.findIndex(other => this._fold(other.name) === this._fold(column));
         return index === -1 ? Infinity : index;
      };
      const actions = [
         ...[...dropIndexes.filter(index => !this._indexesDroppedFirst(dropIndexes, work).includes(index)), ...this._indexesOfForeigns(work)].map(index => this._dropIndex(index)),
         ...[...definitions].sort(([a], [b]) => order(a) - order(b) || 0).flatMap(([, sql]) => sql),
         ...addIndexes.map(index => `ADD ${this._index(index)}`),
         ...addChecks.map(check => `ADD ${this._check(check)}`)
      ];
      if (actions.length) {
         statements.push({
            sql: this._alter(name, actions),
            risks: [...this._addedRisks(added, name), ...changed.flatMap(change => this._riskOf(change, name)), ...[...addIndexes, ...addChecks].map(item => risks.get(item)).filter(Boolean)]
         });
      }
      statements.push(...this._changeOptions(work).map(sql => ({ sql })));
      return statements;
   }

   private _changeOptions ({ name, source, properties }: TableWork): string[] {
      const has = (property: string) => properties.some(other => other.name === property);
      const options = this._options({
         options: Object.fromEntries(Object.entries(source.options ?? {}).filter(([key]) => has(key))),
         comment: has('comment') ? source.comment : undefined
      });
      return [
         ...(options ? [this._alter(name, [options])] : []),
         ...(has('comment') && !source.comment ? [this._alter(name, ['COMMENT=\'\''])] : []),
         ...(has('versioning') ? [this._alter(name, [`${source.properties?.versioning ? 'ADD' : 'DROP'} SYSTEM VERSIONING`])] : [])
      ];
   }

   protected _dropColumns (name: string, removed: TableWork['removed']): MigrationStatement[] {
      return [{ sql: this._alter(name, removed.map(({ column }) => `DROP COLUMN ${this._id(column.name)}`)), risks: removed.flatMap(({ change, column }) => this._riskOf({ change, after: column }, name)) }];
   }

   // Script

   protected _noteReplaced () {
      super._noteReplaced();
      this.notes.push('Every statement is final: if one fails, the ones before it stay. Compare the schemas again to see what is left');
   }

   script (comments: string[]) {
      const { statements } = this;
      const isRoutine = ({ sql }: MigrationStatement) => /;/.test(sql) && /^CREATE\b/.test(sql) && !/^CREATE TABLE\b/.test(sql);
      const lines: string[] = [];
      let isDelimited = false;
      const delimit = (isNeeded: boolean) => {
         if (isDelimited !== isNeeded) lines.push(`DELIMITER ${isNeeded ? ';;' : ';'}`);
         isDelimited = isNeeded;
      };
      // A server that is not strict cuts the values that don't fit in the new type, with just a warning. Not for the
      // objects with code: each one keeps the mode it's created with, and runs in it
      let isStrict = false;
      const setStrict = (isNeeded: boolean) => {
         if (isStrict !== isNeeded) {
            lines.push(isNeeded
               ? 'SET @ANTARES_SQL_MODE = @@SESSION.sql_mode;\n\nSET SESSION sql_mode = CONCAT(@@SESSION.sql_mode, \',STRICT_ALL_TABLES\');'
               : 'SET SESSION sql_mode = @ANTARES_SQL_MODE;');
         }
         isStrict = isNeeded;
      };
      for (const statement of statements) {
         const isTable = /^(CREATE TABLE|ALTER TABLE|UPDATE|INSERT)\b/.test(statement.sql);
         const hasCode = !isTable && /^(CREATE|ALTER)\b/.test(statement.sql) && !/^CREATE (UNIQUE |FULLTEXT |SPATIAL )?INDEX\b/.test(statement.sql);
         if (isTable || hasCode) {
            if (isStrict !== isTable) delimit(false);
            setStrict(isTable);
         }
         delimit(isRoutine(statement));
         lines.push(`${riskComments(statement)}${statement.sql}${isDelimited ? '\n;;' : ';'}`);
      }
      delimit(false);
      setStrict(false);
      return [asComments([...comments, ...this.notes]), ...(statements.length ? [`USE ${this._id(this._target.name)};`] : []), ...lines].join('\n\n') + '\n';
   }
}
