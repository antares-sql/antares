import { SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotObjectType, SnapshotTable } from 'common/interfaces/schemaDiff';
import { parseEnumValues } from 'common/libs/enumValues';
import { TextNames } from 'common/libs/schemaDiff/names';
import { typeRisk } from 'common/libs/schemaDiff/typeRisk';
import { isVersionInRange } from 'common/libs/versionUtils';

import { asComments, ColumnChange, MigrationInput, MigrationStatement, MigrationWriter, ObjectWork, riskComments, TableWork, words } from '../../core/MigrationWriter';
import { PostgreSQLDialect } from './PostgreSQLDialect';

const KEYWORDS: Partial<Record<SnapshotObjectType, string>> = { materializedView: 'MATERIALIZED VIEW' };
const SERIALS: Record<string, string> = { smallint: 'smallserial', integer: 'serial', bigint: 'bigserial' };
const TYPES: SnapshotObjectType[] = ['type', 'domain'];

/** Name and arguments, then what it returns: a function can't be replaced by one where they are not the same */
const headOf = (definition: string) => definition.split(/\n LANGUAGE /)[0];

/** Script for PostgreSQL. In a transaction: nothing changes if a statement fails, but the values added to the enumerations */
export class PostgreSQLMigrationWriter extends MigrationWriter {
   /** The server follows the new names by itself */
   protected readonly _holdsRenamed = false;

   constructor (input: MigrationInput) {
      super(input, new PostgreSQLDialect());
   }

   // What has to step aside

   private _isChanged ({ before, after }: ColumnChange, ...names: (keyof SnapshotColumn)[]) {
      return names.some(name => (before[name] ?? '') !== (after[name] ?? ''));
   }

   /** The old one has another name until every column has the new one */
   protected _replacedTypes () {
      return this._objects.filter(({ type, object, before, after }) => TYPES.includes(type) && object && before && after && before.definition !== after.definition && !this._addedValues(before, after))
         .map(({ after }) => after.name);
   }

   protected _isDisturbed (change: ColumnChange) {
      return this._isChanged(change, 'type', 'collation');
   }

   protected _isReplacedColumn (before: SnapshotColumn, after: SnapshotColumn) {
      if (!after.generated) return !!before.generated && !isVersionInRange(this._target.version, { minVersion: '13' });
      if (!before.generated || before.generated.stored !== after.generated.stored) return true;
      return before.generated.expression !== after.generated.expression && !isVersionInRange(this._target.version, { minVersion: '17' });
   }

   /** The server writes them again by itself */
   protected _stepsAside () {
      return false;
   }

   protected _foreignStepsAside () {
      return false;
   }

   protected _holdsWhatItUses ({ type }: SnapshotObject) {
      return ['view', 'materializedView', 'trigger', 'function', 'procedure', 'aggregate'].includes(type);
   }

   /** Only the types of the arguments and of the result hold a routine, not what is in its body */
   protected _namesOfUsed (object: SnapshotObject): TextNames {
      return ['function', 'procedure', 'aggregate'].includes(object.type) ? { objects: this._namesToCreate(object), all: new Set() } : super._namesOfUsed(object);
   }

   protected _isReplacedObject ({ type, definition }: SnapshotObject, after: SnapshotObject) {
      if (TYPES.includes(type) || type === 'sequence') return false;
      if (type === 'function' || type === 'procedure') return headOf(definition) !== headOf(after.definition);
      return definition !== after.definition || type !== 'trigger';
   }

   protected _namesToCreate (object: SnapshotObject) {
      const { type, definition } = object;
      if (type === 'aggregate') return new Set([...this._names(definition).all, ...this._names(object.signature ?? '').objects]);
      // The body is not checked: `check_function_bodies`
      const text = type === 'function' || type === 'procedure' ? definition.replace(/\bAS (\$\w*\$)[\s\S]*\1/, '') : definition;
      return this._names(text, true).objects;
   }

   /** Values to add to an enumeration, null if some have to be removed or moved */
   private _addedValues (before: SnapshotObject, after: SnapshotObject): { value: string; position: string }[] | null {
      if (![before, after].every(({ definition }) => definition.startsWith('ENUM ('))) return null;
      const [old, wanted] = [before, after].map(({ definition }) => parseEnumValues(definition));
      if (wanted.filter(value => old.includes(value)).join('\0') !== old.join('\0')) return null;
      return wanted.flatMap((value, i) => old.includes(value) ? [] : [{ value, position: i ? ` AFTER ${this._str(wanted[i - 1])}` : ` BEFORE ${this._str(wanted[1])}` }]);
   }

   // Objects

   private _routineRef ({ type, name, signature }: SnapshotObject) {
      return `${this._ref(name)}(${signature || (type === 'aggregate' ? '*' : '')})`;
   }

   private _objectRef (object: SnapshotObject) {
      const keyword = KEYWORDS[object.type] ?? object.type.toUpperCase();
      if (object.type === 'trigger') return `TRIGGER ${this._id(object.name)} ON ${this._ref(object.table)}`;
      return `${keyword} ${object.signature === undefined ? this._ref(object.name) : this._routineRef(object)}`;
   }

   protected _dropObject ({ before }: ObjectWork) {
      return [`DROP ${this._objectRef(before)}`];
   }

   private _comment (object: SnapshotObject) {
      return `COMMENT ON ${this._objectRef(object)} IS ${object.comment ? this._str(object.comment) : 'NULL'}`;
   }

   protected _writeObject (work: ObjectWork): MigrationStatement[] {
      const { before, after, isReplaced } = work;
      const isNew = !before || isReplaced;
      const statements = this._objectStatements(after, isNew ? undefined : before);
      if (isNew ? after.comment : (before.comment ?? '') !== (after.comment ?? '')) statements.push(this._comment(after));
      const isModule = ['function', 'procedure', 'view', 'materializedView', 'trigger'].includes(after.type);
      return statements.map((sql, i) => ({ sql, isModule: isModule && !i }));
   }

   private _objectStatements (after: SnapshotObject, before?: SnapshotObject): string[] {
      const { type, name, definition, properties = {} } = after;
      const ref = this._ref(name);
      const sql = definition.trim().replace(/;$/, '');
      if (before && before.definition === definition && (TYPES.includes(type) || type === 'sequence')) return [];
      switch (type) {
         case 'type':
         case 'domain':
            if (before && this._addedValues(before, after)) return []; // Before the transaction
            return [
               ...(before ? [`ALTER ${type.toUpperCase()} ${ref} RENAME TO ${this._id(this._oldTypeName(name))}`] : []),
               `CREATE ${type.toUpperCase()} ${ref} AS ${sql}`
            ];
         case 'sequence': return [before ? `ALTER SEQUENCE ${ref} ${sql}${/ CYCLE$/.test(sql) ? '' : ' NO CYCLE'}` : `CREATE SEQUENCE ${ref} ${sql}`];
         case 'aggregate': return [`CREATE AGGREGATE ${this._routineRef(after)} (${sql})`];
         case 'view': return [`CREATE VIEW ${ref}${properties.options ? ` WITH (${properties.options})` : ''} AS\n${sql}`];
         case 'materializedView': return [
            `CREATE MATERIALIZED VIEW ${ref}${properties.options ? ` WITH (${properties.options})` : ''} AS\n${sql}`,
            ...(properties.indexes ? properties.indexes.split(';\n') : [])
         ];
         case 'trigger': {
            const states: Record<string, string> = { disabled: 'DISABLE', replica: 'ENABLE REPLICA', always: 'ENABLE ALWAYS' };
            const state = states[properties.state] ?? (before ? 'ENABLE' : '');
            return [
               ...(before && before.definition === definition ? [] : [sql]),
               ...(state ? [`ALTER TABLE ${this._ref(after.table)} ${state} TRIGGER ${this._id(name)}`] : [])
            ];
         }
         default: return [sql];
      }
   }

   // Constraints and indexes

   private _alter (table: string, ...actions: string[]) {
      return `ALTER TABLE ${this._ref(table)}${actions.length > 1 ? `\n   ${actions.join(',\n   ')}` : ` ${actions[0]}`}`;
   }

   private _constraint (name: string) {
      return name ? `CONSTRAINT ${this._id(name)} ` : '';
   }

   protected _dropForeign (table: string, { name }: SnapshotForeign) {
      return [this._alter(table, `DROP CONSTRAINT ${this._id(name)}`)];
   }

   protected _addForeign (table: string, { name, columns, refSchema, refTable, refColumns, onUpdate, onDelete, extra = '' }: SnapshotForeign) {
      const match = extra.startsWith('MATCH FULL');
      return [this._alter(table, 'ADD ' + words(
         `${this._constraint(name)}FOREIGN KEY (${this._ids(columns)}) REFERENCES ${this._ref(refTable, refSchema)} (${this._ids(refColumns)})`,
         match && 'MATCH FULL', `ON UPDATE ${onUpdate} ON DELETE ${onDelete}`, extra.replace(/^MATCH FULL ?/, '')
      ))];
   }

   protected _dropChecks (table: string, checks: SnapshotCheck[]) {
      return checks.map(({ name }) => this._alter(table, `DROP CONSTRAINT ${this._id(name)}`));
   }

   private _check ({ name, clause, extra }: SnapshotCheck) {
      return words(this._constraint(name) + (/^EXCLUDE\b/.test(clause) ? clause : `CHECK (${clause})`), extra);
   }

   protected _dropIndexes (table: string, indexes: SnapshotIndex[]) {
      return indexes.map(({ name, isConstraint }) => isConstraint ? this._alter(table, `DROP CONSTRAINT ${this._id(name)}`) : `DROP INDEX ${this._ref(name)}`);
   }

   private _indexConstraint ({ name, type, parts, include, extra = '' }: SnapshotIndex) {
      const nulls = 'NULLS NOT DISTINCT';
      return words(
         this._constraint(name) + (type === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE'), extra.startsWith(nulls) && nulls, `(${this._ids(parts.map(({ column }) => column))})`,
         include?.length && `INCLUDE (${this._ids(include)})`, extra.replace(nulls, '').trim()
      );
   }

   private _createIndex (table: string, { name, type, parts, method, include, where, extra }: SnapshotIndex) {
      const list = parts.map(({ column, expression, modifiers }) => words(column === undefined ? `(${expression})` : this._id(column), modifiers)).join(', ');
      return words(
         `CREATE ${type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX${name ? ` ${this._id(name)}` : ''} ON ${this._ref(table)}`, method && method !== 'btree' && `USING ${method}`, `(${list})`,
         include?.length && `INCLUDE (${this._ids(include)})`, extra, where && `WHERE ${where}`
      );
   }

   // Tables

   private _increment (autoIncrement: string) {
      return /INCREMENT (-?\d+)/.exec(autoIncrement)?.[1];
   }

   private _column ({ name, type, nullable, default: value, autoIncrement, generated, collation }: SnapshotColumn) {
      const isSerial = autoIncrement?.startsWith('serial');
      const increment = autoIncrement && this._increment(autoIncrement);
      return words(
         this._id(name),
         isSerial ? SERIALS[type] ?? type : type,
         collation && `COLLATE ${collation}`,
         generated && `GENERATED ALWAYS AS (${generated.expression}) ${generated.stored ? 'STORED' : 'VIRTUAL'}`,
         autoIncrement && !isSerial && `GENERATED ${autoIncrement.replace(/ INCREMENT .*/, '')}${increment ? ` (INCREMENT BY ${increment})` : ''}`,
         !generated && !autoIncrement && value !== undefined && `DEFAULT ${value}`,
         !nullable && 'NOT NULL'
      );
   }

   /** The sequence of a serial column counts one by one, unless it's told */
   private _serialIncrement (table: string, { name, autoIncrement }: SnapshotColumn): string[] {
      const increment = autoIncrement?.startsWith('serial') && this._increment(autoIncrement);
      return increment ? [`ALTER SEQUENCE ${this._ref(`${table}_${name}_seq`)} INCREMENT BY ${increment}`] : [];
   }

   private _commentColumn (table: string, { name, comment }: SnapshotColumn) {
      return `COMMENT ON COLUMN ${this._ref(table)}.${this._id(name)} IS ${comment ? this._str(comment) : 'NULL'}`;
   }

   protected _renameTable (from: string, to: string) {
      return `ALTER TABLE ${this._ref(from)} RENAME TO ${this._id(to)}`;
   }

   protected _renameColumn ({ name }: TableWork, { oldName, after }: ColumnChange) {
      return `ALTER TABLE ${this._ref(name)} RENAME COLUMN ${this._id(oldName)} TO ${this._id(after.name)}`;
   }

   protected _createTable ({ name, columns, indexes, checks, comment, properties = {}, options = {} }: SnapshotTable) {
      const lines = [
         ...columns.map(column => this._column(column)),
         ...indexes.filter(({ isConstraint }) => isConstraint).map(index => this._indexConstraint(index)),
         ...checks.map(check => this._check(check))
      ];
      return [
         `CREATE ${properties.unlogged ? 'UNLOGGED ' : ''}TABLE ${this._ref(name)} (\n   ${lines.join(',\n   ')}\n)${options.storage ? ` WITH (${options.storage})` : ''}`,
         ...columns.flatMap(column => this._serialIncrement(name, column)),
         ...indexes.filter(({ isConstraint }) => !isConstraint).map(index => this._createIndex(name, index)),
         ...(properties.rowSecurity ? [this._alter(name, 'ENABLE ROW LEVEL SECURITY')] : []),
         ...(comment ? [`COMMENT ON TABLE ${this._ref(name)} IS ${this._str(comment)}`] : []),
         ...columns.filter(column => column.comment).map(column => this._commentColumn(name, column))
      ];
   }

   /** Actions of ALTER TABLE for a column, and statements to run after it */
   private _changeColumn (table: string, change: ColumnChange): { actions: string[]; after: string[] } {
      const { before, after, isReplaced, isRetyped } = change;
      const column = `ALTER COLUMN ${this._id(after.name)}`;
      if (isReplaced) return { actions: [...(before.generated ? [] : [`DROP COLUMN ${this._id(after.name)}`]), `ADD COLUMN ${this._column(after)}`], after: after.comment ? [this._commentColumn(table, after)] : [] };

      const actions: string[] = [];
      const last: string[] = [];
      const [wasSerial, isSerial] = [before, after].map(({ autoIncrement }) => !!autoIncrement?.startsWith('serial'));
      const [wasIdentity, isIdentity] = [!!before.autoIncrement && !wasSerial, !!after.autoIncrement && !isSerial];
      const hasNewType = isRetyped || this._isChanged(change, 'type', 'collation');
      const valueOf = ({ default: value, generated }: SnapshotColumn) => generated ? undefined : value;
      const hasNewDefault = !isIdentity && !(wasSerial && isSerial) && valueOf(before) !== valueOf(after);

      if (before.generated && !after.generated) actions.push(`${column} DROP EXPRESSION`);
      else if (before.generated && before.generated.expression !== after.generated.expression) actions.push(`${column} SET EXPRESSION AS (${after.generated.expression})`);
      if (wasIdentity && !isIdentity) actions.push(`${column} DROP IDENTITY`);
      const hadDefault = !wasIdentity && valueOf(before) !== undefined;
      if (hadDefault && (hasNewType || isIdentity || (hasNewDefault && after.default === undefined))) actions.push(`${column} DROP DEFAULT`);
      if (hasNewType) {
         const cast = isRetyped ? `::text${/\[\]$/.test(after.type) ? '[]' : ''}` : '';
         // Only where it's needed: a cast cuts the values that are too long, without it the server refuses them
         const isConverted = !after.generated && (isRetyped || typeRisk('pg', before.type, after.type)?.risk === 'losesData');
         actions.push(`${column} TYPE ${after.type}${after.collation ? ` COLLATE ${after.collation}` : ''}${isConverted ? ` USING ${this._id(after.name)}${cast}::${after.type}` : ''}`);
      }
      if (before.nullable !== after.nullable) actions.push(`${column} ${after.nullable ? 'DROP' : 'SET'} NOT NULL`);

      const sequence = wasSerial && !isSerial && /^nextval\('(.*)'::regclass\)$/.exec(before.default ?? '')?.[1];
      const numberFrom = (name: string) => `SELECT setval(${name}, COALESCE((SELECT max(${this._id(after.name)}) FROM ${this._ref(table)}), 0) + 1, false)`;
      if (isSerial && !wasSerial) {
         const name = this._ref(`${table}_${after.name}_seq`);
         const increment = this._increment(after.autoIncrement);
         last.push(
            `CREATE SEQUENCE ${name} AS ${after.type}${increment ? ` INCREMENT BY ${increment}` : ''} OWNED BY ${this._ref(table)}.${this._id(after.name)}`,
            numberFrom(this._str(name)),
            this._alter(table, `${column} SET DEFAULT nextval(${this._str(name)})`)
         );
      }
      else if (!isSerial && !isIdentity && after.default !== undefined && !after.generated && (hasNewType || hasNewDefault)) actions.push(`${column} SET DEFAULT ${after.default}`);
      else if (isSerial && hasNewType) actions.push(`${column} SET DEFAULT ${before.default}`);
      if (isSerial && wasSerial && before.autoIncrement !== after.autoIncrement) {
         const name = /^nextval\('(.*)'::regclass\)$/.exec(before.default ?? '')?.[1];
         if (name) last.push(`ALTER SEQUENCE ${name} INCREMENT BY ${this._increment(after.autoIncrement) ?? 1}`);
      }

      // Before the new one, or it would still be the one of the column
      if (sequence) last.push(`DROP SEQUENCE ${sequence}`);
      if (isIdentity && !wasIdentity) {
         const increment = this._increment(after.autoIncrement);
         last.push(
            this._alter(table, `${column} ADD GENERATED ${after.autoIncrement.replace(/ INCREMENT .*/, '')}${increment ? ` (INCREMENT BY ${increment})` : ''}`),
            numberFrom(`pg_get_serial_sequence(${this._str(this._ref(table))}, ${this._str(after.name)})`)
         );
      }
      else if (isIdentity && before.autoIncrement !== after.autoIncrement)
         actions.push(`${column} SET GENERATED ${after.autoIncrement.replace(/ AS IDENTITY.*/, '')} SET INCREMENT BY ${this._increment(after.autoIncrement) ?? 1}`);
      if ((before.comment ?? '') !== (after.comment ?? '')) last.push(this._commentColumn(table, after));
      return { actions, after: last };
   }

   protected _alterTable (work: TableWork): MigrationStatement[] {
      const { name, added, changed, addIndexes, addChecks, properties, risks } = work;
      const statements: MigrationStatement[] = [];
      const filled = added.filter(({ fill }) => fill);
      const actions = added.map(({ column, fill }) => `ADD COLUMN ${this._column(fill ? { ...column, nullable: true } : column)}`);
      const last = [...added.flatMap(({ column }) => this._serialIncrement(name, column)), ...added.filter(({ column }) => column.comment).map(({ column }) => this._commentColumn(name, column))];
      for (const change of changed) {
         const written = this._changeColumn(name, change);
         actions.push(...written.actions);
         last.push(...written.after);
      }
      const add = (list: string[], more: Partial<MigrationStatement> = {}) => statements.push(...list.map(sql => ({ sql, ...more })));
      const columnRisks = [...this._addedRisks(added, name), ...changed.flatMap(change => this._riskOf(change, name))];
      if (actions.length) add([this._alter(name, ...actions)], { risks: columnRisks });
      if (filled.length) {
         add(filled.map(column => this._fillStatement(name, column)));
         add([this._alter(name, ...filled.filter(({ column }) => !column.nullable).map(({ column }) => `ALTER COLUMN ${this._id(column.name)} SET NOT NULL`))]);
      }
      add(last);
      for (const index of addIndexes) add([index.isConstraint ? this._alter(name, `ADD ${this._indexConstraint(index)}`) : this._createIndex(name, index)], { risks: risks.has(index) ? [risks.get(index)] : [] });
      for (const check of addChecks) add([this._alter(name, `ADD ${this._check(check)}`)], { risks: risks.has(check) ? [risks.get(check)] : [] });

      for (const { name: property, source } of properties) {
         switch (property) {
            case 'unlogged': add([this._alter(name, `SET ${source ? 'UNLOGGED' : 'LOGGED'}`)]); break;
            case 'rowSecurity': add([this._alter(name, `${source ? 'ENABLE' : 'DISABLE'} ROW LEVEL SECURITY`)]); break;
            case 'comment': add([`COMMENT ON TABLE ${this._ref(name)} IS ${source ? this._str(source) : 'NULL'}`]); break;
            case 'storage': {
               const names = (options: string | undefined) => (options ?? '').split(', ').filter(Boolean).map(option => option.split('=')[0]);
               const removed = names(work.before.options?.storage).filter(option => !names(source).includes(option));
               add([...(source ? [this._alter(name, `SET (${source})`)] : []), ...(removed.length ? [this._alter(name, `RESET (${removed.join(', ')})`)] : [])]);
               break;
            }
         }
      }
      return statements;
   }

   protected _dropColumns (name: string, removed: TableWork['removed']): MigrationStatement[] {
      return [{ sql: this._alter(name, ...removed.map(({ column }) => `DROP COLUMN ${this._id(column.name)}`)), risks: removed.flatMap(({ change, column }) => this._riskOf({ change, after: column }, name)) }];
   }

   // Script

   protected _first (): MigrationStatement[] {
      return this._objects.flatMap(({ object, before, after, risk }) => {
         const values = object && before && after && before.type === 'type' ? this._addedValues(before, after) : null;
         return (values ?? []).map(({ value, position }) => ({ sql: `ALTER TYPE ${this._ref(after.name)} ADD VALUE ${this._str(value)}${position}`, isOutside: true, risks: risk ? [risk] : [] }));
      });
   }

   protected _last () {
      return this._replacedTypes().map((name): MigrationStatement => {
         const { type } = this._objects.find(({ after }) => after?.name === name);
         return { sql: `DROP ${type.toUpperCase()} ${this._ref(this._oldTypeName(name))}` };
      });
   }

   script (comments: string[]) {
      const { statements } = this;
      const write = (list: MigrationStatement[]) => list.map(statement => `${riskComments(statement)}${statement.sql};`);
      const outside = statements.filter(({ isOutside }) => isOutside);
      const inside = statements.filter(({ isOutside }) => !isOutside);
      if (outside.length) this.notes.push('The values added to the types can\'t be in the transaction: they stay also if the rest fails');
      const path = [this._target.name, ...Object.keys(this._target.extensionNames ?? {})].filter((name, i, all) => all.indexOf(name) === i);
      return [
         asComments([...comments, ...this.notes]),
         ...write(outside),
         ...(inside.length ? [`BEGIN;\nSET LOCAL search_path TO ${this._ids(path)};\nSET LOCAL check_function_bodies = off;`, ...write(inside), 'COMMIT;'] : [])
      ].join('\n\n') + '\n';
   }
}
