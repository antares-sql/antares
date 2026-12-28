import { SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';
import { changeKey, objectKey } from 'common/libs/schemaDiff/migrationItems';
import { Rebuilt, rebuiltTables, typeText } from 'common/libs/schemaDiff/rebuiltTables';

import { asComments, ColumnChange, MigrationInput, MigrationStatement, MigrationWriter, ObjectWork, riskComments, sortByUse, TableWork, words } from '../../core/MigrationWriter';
import { DuckDBDialect } from './DuckDBDialect';

/** The other types are not told from the ones that have no name */
const NAMED_TYPE = /^(?:ENUM|STRUCT|UNION)\(/;

/**
 * Script for DuckDB, in a transaction. ALTER TABLE does little, and nothing at all to a table that something else depends on:
 * the others are created again (rebuiltTables.ts). The rows wait in temporary tables, because all the tables that refer to each
 * other, the types and the macros they use have to be dropped before any of them is created.
 */
export class DuckDBMigrationWriter extends MigrationWriter {
   protected readonly _rebuildsGenerated = 'never';
   protected readonly _holdsRenamed = false;
   protected readonly _hasInlineForeigns = true;
   private _rebuiltItems: Rebuilt;

   constructor (input: MigrationInput) {
      super(input, input.dialect ?? new DuckDBDialect());
   }

   protected _ref (name: string, schema = this._target.name) {
      return (this._dialect as DuckDBDialect).objectRef(schema, name);
   }

   // What has to step aside

   private get _rebuilt () {
      this._rebuiltItems ??= rebuiltTables(this._diff)(this._diff.objects.flatMap(object => {
         const key = objectKey(object);
         if (object.type !== 'table' || object.status !== 'change') return object.status !== 'equal' && this._isChosen(key) ? [{ object }] : [];
         return object.changes.filter(change => this._isChosen(changeKey(key, change))).map(change => ({ object, change }));
      }).filter(({ object }) => object.type !== 'table' || object.status === 'change'));
      return this._rebuiltItems;
   }

   protected _isRebuilt ({ name }: TableWork) {
      return this._rebuilt.tables.has(this._fold(name));
   }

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

   /** The statement of a trigger is bound to its tables. The views are only a text */
   protected _holdsWhatItUses ({ type }: SnapshotObject) {
      return type === 'trigger';
   }

   protected _goneTables () {
      const moved = this._tables.filter(work => this._isRebuilt(work) || work.name !== work.oldName || work.removed.length || work.changed.some(change => this._isMoved(change)));
      return [...super._goneTables(), ...moved.flatMap(({ name, oldName }) => [name, oldName])];
   }

   private _isMoved ({ oldName, before, after }: ColumnChange) {
      return oldName !== after.name || before.type !== after.type || before.nullable !== after.nullable;
   }

   protected _isReplacedObject (before: SnapshotObject) {
      if (before.type === 'type') return this._rebuilt.types.has(this._fold(before.name));
      return this._diff.objects.some(({ target, properties }) => target === before && properties.some(({ name }) => name !== 'comment'));
   }

   /** Also the text of a macro is checked when it's created */
   protected _namesToCreate ({ definition }: SnapshotObject) {
      return this._names(definition).objects;
   }

   // Types: the columns have their content, not their name

   private _namedTypes () {
      return this._objects.filter(({ type, after }) => type === 'type' && after && NAMED_TYPE.test(typeText(after)))
         .map(({ after }) => ({ name: after.name, text: typeText(after) })).sort((a, b) => b.text.length - a.text.length);
   }

   private _type (text: string) {
      const types = this._namedTypes();
      if (!types.length) return text;
      const any = new RegExp(types.map(type => type.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
      return text.replace(any, found => this._ref(types.find(type => type.text === found).name));
   }

   protected _namesOfTable (table: SnapshotTable) {
      const names = super._namesOfTable(table);
      this._namedTypes().filter(({ text }) => table.columns.some(({ type }) => type.includes(text))).forEach(({ name }) => names.add(this._fold(name)));
      return names;
   }

   // Objects

   private _comment (kind: string, ref: string, comment: string | undefined): MigrationStatement {
      return { sql: `COMMENT ON ${kind} ${ref} IS ${comment ? this._str(comment) : 'NULL'}` };
   }

   private _kind ({ type, signature }: SnapshotObject) {
      return type === 'function' ? words('MACRO', signature === 'TABLE' && 'TABLE') : type.toUpperCase();
   }

   private _dropAny ({ type, name, table, ...object }: SnapshotObject) {
      if (type !== 'trigger') return `DROP ${this._kind({ type, name, ...object })} ${this._ref(name)}`;
      return `DROP TRIGGER ${this._id(name)} ON ${this._ref(this._tables.find(work => work.name === table)?.oldName ?? table)}`;
   }

   /** Triggers and types are dropped with the tables, in `_first()` */
   protected _dropObject ({ type, before }: ObjectWork) {
      return ['trigger', 'type'].includes(type) ? [] : [this._dropAny(before)];
   }

   protected _writeObject ({ before, after, isReplaced }: ObjectWork): MigrationStatement[] {
      const { type, name, table, definition, comment } = after;
      const comments = comment || before?.comment ? [this._comment(this._kind(after), this._ref(name), comment)] : [];
      if (before && !isReplaced) return comments;
      const ref = this._ref(name);
      let sql: string;
      switch (type) {
         case 'type': sql = `CREATE TYPE ${ref} AS ${definition}`; break;
         case 'sequence': sql = `CREATE SEQUENCE ${ref} ${definition}`; break;
         case 'function': sql = `CREATE MACRO ${ref}${definition.trim()}`; break;
         case 'trigger': {
            const [, event, body] = /^(.*?)\n(.*)$/s.exec(definition);
            return [{ sql: `CREATE TRIGGER ${this._id(name)} ${event} ON ${this._ref(table)} ${body}`, isModule: true }];
         }
         default: sql = `CREATE VIEW ${ref} AS ${definition}`;
      }
      return [{ sql }, ...comment ? comments : []];
   }

   protected _noteReplaced () {
      if (this._objects.some(({ type, before, after }) => type === 'sequence' && after && !before)) this.notes.push('The new sequences start from their first value: DuckDB doesn\'t tell the one of the source');
   }

   // Constraints and indexes

   protected _dropForeign (): string[] {
      return [];
   }

   protected _addForeign (): string[] {
      return [];
   }

   protected _dropChecks (): string[] {
      return [];
   }

   protected _dropIndexes (_table: string, indexes: SnapshotIndex[], work: TableWork) {
      return this._isRebuilt(work) ? [] : indexes.map(({ name }) => `DROP INDEX ${this._ref(name)}`);
   }

   private _createIndex (table: string, { name, type, parts, comment }: SnapshotIndex): MigrationStatement[] {
      const list = parts.map(({ column, expression }) => column === undefined ? `(${expression})` : this._id(column)).join(', ');
      return [
         { sql: `CREATE ${type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX ${this._id(name)} ON ${this._ref(table)} (${list})` },
         ...(comment ? [this._comment('INDEX', this._ref(name), comment)] : [])
      ];
   }

   // Tables

   private _column ({ name, type, nullable, default: value, generated, collation }: SnapshotColumn) {
      const head = `${this._id(name)} ${this._type(type)}`;
      if (generated) return `${head} GENERATED ALWAYS AS (${generated.expression})`;
      return words(head, collation && `COLLATE ${collation}`, value !== undefined && `DEFAULT ${value}`, !nullable && 'NOT NULL');
   }

   private _createTableOnly ({ name, columns, indexes, foreigns, checks }: SnapshotTable) {
      const lines = [
         ...columns.map(column => this._column(column)),
         ...indexes.filter(({ isConstraint }) => isConstraint).map(({ type, parts }) => `${type === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE'} (${this._ids(parts.map(({ column }) => column))})`),
         ...foreigns.map(({ columns: names, refTable, refColumns }: SnapshotForeign) => `FOREIGN KEY (${this._ids(names)}) REFERENCES ${this._ref(refTable)} (${this._ids(refColumns)})`),
         ...checks.map(({ clause }: SnapshotCheck) => `CHECK (${clause})`)
      ];
      return `CREATE TABLE ${this._ref(name)} (\n   ${lines.join(',\n   ')}\n)`;
   }

   private _columnComment (table: string, { name, comment }: SnapshotColumn) {
      return this._comment('COLUMN', `${this._ref(table)}.${this._id(name)}`, comment);
   }

   private _tableExtras ({ name, columns, indexes, comment }: SnapshotTable, risks?: TableWork['risks']): MigrationStatement[] {
      return [
         ...indexes.filter(({ isConstraint }) => !isConstraint).flatMap(index => this._withRisk(this._createIndex(name, index), risks?.get(index))),
         ...(comment ? [this._comment('TABLE', this._ref(name), comment)] : []),
         ...columns.filter(column => column.comment).map(column => this._columnComment(name, column))
      ];
   }

   private _withRisk ([first, ...others]: MigrationStatement[], risk: MigrationStatement['risks'][number] | undefined): MigrationStatement[] {
      return [risk ? { ...first, risks: [risk] } : first, ...others];
   }

   protected _createTable (table: SnapshotTable) {
      return [this._createTableOnly(table), ...this._tableExtras(table).map(({ sql }) => sql)];
   }

   protected _renameTable (from: string, to: string) {
      return `ALTER TABLE ${this._ref(from)} RENAME TO ${this._id(to)}`;
   }

   protected _renameColumn ({ name }: TableWork, { oldName, after }: ColumnChange) {
      return `ALTER TABLE ${this._ref(name)} RENAME COLUMN ${this._id(oldName)} TO ${this._id(after.name)}`;
   }

   /** The others get their new names with their rows */
   protected _renameStatements () {
      return this._tables.filter(work => !this._isRebuilt(work)).flatMap(work => this._renamesOf(work));
   }

   protected _alterTable (work: TableWork): MigrationStatement[] {
      if (this._isRebuilt(work)) return this._writeRebuilt(work);
      const { name, source, added, changed, removed, addIndexes, properties, risks } = work;
      const alter = (sql: string, more: Partial<MigrationStatement> = {}): MigrationStatement => ({ sql: `ALTER TABLE ${this._ref(name)} ${sql}`, ...more });
      return [
         ...added.flatMap(({ column }) => [alter(`ADD COLUMN ${this._column(column)}`), ...(column.comment ? [this._columnComment(name, column)] : [])]),
         ...changed.flatMap(change => {
            const { before, after } = change;
            const column = `ALTER COLUMN ${this._id(after.name)}`;
            const statements = [
               ...(before.type === after.type ? [] : [alter(`${column} SET DATA TYPE ${this._type(after.type)}`)]),
               ...(before.nullable === after.nullable ? [] : [alter(`${column} ${after.nullable ? 'DROP' : 'SET'} NOT NULL`)])
            ];
            return [
               ...(statements.length ? [{ ...statements[0], risks: this._riskOf(change, name) }, ...statements.slice(1)] : []),
               ...((before.default ?? '') === (after.default ?? '') ? [] : [alter(`${column} ${after.default === undefined ? 'DROP DEFAULT' : `SET DEFAULT ${after.default}`}`)]),
               ...((before.comment ?? '') === (after.comment ?? '') ? [] : [this._columnComment(name, after)])
            ];
         }),
         // An index on any column would be in the way
         ...removed.map(({ column, change }) => alter(`DROP COLUMN ${this._id(column.name)}`, { risks: this._riskOf({ change, after: column }, name) })),
         ...addIndexes.flatMap(index => this._withRisk(this._createIndex(name, index), risks.get(index))),
         ...(properties.some(property => property.name === 'comment') ? [this._comment('TABLE', this._ref(name), source.comment)] : [])
      ];
   }

   /** Done by `_alterTable()` */
   protected _dropColumns (): MigrationStatement[] {
      return [];
   }

   protected _isTouched (work: TableWork) {
      return super._isTouched(work) || work.removed.length > 0;
   }

   // Tables created again

   private _copyName (table: string) {
      return `temp.${this._id(`Antares_copy_${table}`)}`;
   }

   /** With the new names. The ones that go away only if the values of the new columns can be made of them */
   private _copyRows (work: TableWork): MigrationStatement {
      const { name, oldName, before, added, changed, removed } = work;
      const types = this._target.objects.filter(({ type, name: other }) => type === 'type' && this._rebuilt.types.has(this._fold(other))).map(typeText);
      const hasFill = added.some(({ fill }) => fill && 'value' in fill);
      const columns = before.columns.filter(({ name: column, generated }) => hasFill || (!generated && !removed.some(other => other.column.name === column))).map(({ name: column, type }) => {
         const old = this._id(changed.find(({ after }) => after.name === column)?.oldName ?? column);
         // With the name of a type, that type can't be dropped
         const value = types.some(text => type.includes(text)) ? `CAST(${old} AS ${type})` : old;
         return value === this._id(column) ? value : `${value} AS ${this._id(column)}`;
      });
      return { sql: `CREATE TEMP TABLE ${this._copyName(name).slice('temp.'.length)} AS\nSELECT ${columns.join(', ')} FROM ${this._ref(oldName)}` };
   }

   private _writeRebuilt (work: TableWork): MigrationStatement[] {
      const { name, before, added, changed, removed, addIndexes, addChecks, addForeigns, risks } = work;
      const table = this._finalTable(work);
      const copied = table.columns.filter(({ name: column, generated }) => !generated && !added.some(item => item.column.name === column && !(item.fill && 'value' in item.fill)));
      const values = copied.map(({ name: column, type }) => {
         const fill = added.find(item => item.column.name === column)?.fill as { value: string } | undefined;
         if (fill) return fill.value;
         const isSame = before.columns.find(other => other.name === column).type === type && this._type(type) === type;
         return isSame ? this._id(column) : `CAST(${this._id(column)} AS ${this._type(type)})`;
      });
      const constraints = [...addIndexes.filter(({ isConstraint }) => isConstraint), ...addChecks, ...addForeigns];
      return [
         { sql: this._createTableOnly(table) },
         ...(copied.length
            ? [{
               sql: `INSERT INTO ${this._ref(name)} (${this._ids(copied.map(column => column.name))})\nSELECT ${values.join(', ')} FROM ${this._copyName(name)}`,
               risks: [
                  ...this._addedRisks(added, name), ...changed.flatMap(change => this._riskOf(change, name)), ...removed.flatMap(({ change, column }) => this._riskOf({ change, after: column }, name)),
                  ...constraints.map(item => risks.get(item)).filter(Boolean)
               ]
            }]
            : []),
         { sql: `DROP TABLE ${this._copyName(name)}` },
         ...this._tableExtras(table, risks)
      ];
   }

   /** Puts the rows aside, then drops what has to be dropped: triggers, tables from the ones that refer to others, types from the ones made of others */
   protected _first (): MigrationStatement[] {
      const rebuilt = this._tables.filter(work => this._isRebuilt(work));
      const dropped = new Set(this._droppedTables.map(({ table }) => table.name));
      const triggers = [
         ...this._droppedFirst().filter(({ type }) => type === 'trigger').map(({ before, risk }): MigrationStatement => ({ sql: this._dropAny(before), risks: risk ? [risk] : [] })),
         ...this._target.objects.filter(({ type, table }) => type === 'trigger' && dropped.has(table)).map(trigger => ({ sql: this._dropAny(trigger) }))
      ];
      type Node = { name: string; before: SnapshotTable; statement: MigrationStatement };
      const nodes: Node[] = [
         ...rebuilt.map(({ name, oldName, before }) => ({ name: this._fold(name), before, statement: { sql: this._dropTable(oldName) } })),
         ...this._droppedTables.map(({ table, risk }) => ({ name: this._fold(table.name), before: table, statement: { sql: this._dropTable(table.name), risks: risk ? [risk] : [] } }))
      ];
      const byName = new Map(nodes.map(node => [node.name, node]));
      const parents = ({ name, before }: Node) => before.foreigns.map(({ refTable }) => this._fold(refTable)).filter(other => other !== name && byName.has(other)).map(other => byName.get(other));
      const types = this._objects.filter(({ type, before, after, isReplaced }) => type === 'type' && before && (isReplaced || !after)).sort((a, b) => b.before.definition.length - a.before.definition.length);
      return [
         ...rebuilt.map(work => this._copyRows(work)),
         ...triggers,
         ...sortByUse(nodes, parents).reverse().map(({ statement }) => statement),
         ...types.map(({ before, after, risk }): MigrationStatement => ({ sql: this._dropAny(before), risks: risk && !after ? [risk] : [] }))
      ];
   }

   // Script

   script (comments: string[]) {
      const { statements } = this;
      return [
         asComments([...comments, ...this.notes]),
         `USE ${(this._dialect as DuckDBDialect).schemaName(this._target.name)};\nBEGIN TRANSACTION;`,
         ...statements.map(statement => `${riskComments(statement)}${statement.sql};`),
         'COMMIT;'
      ].join('\n\n') + '\n';
   }
}
