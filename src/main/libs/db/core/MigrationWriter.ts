import {
   ColumnFill, DiffChange, DiffItem, DiffObject, DiffProperty, DiffRisk, DiffRiskReason, MigrationChoices, SchemaDiff, SchemaSnapshot, SnapshotCheck, SnapshotColumn, SnapshotForeign,
   SnapshotIndex, SnapshotObject, SnapshotObjectType, SnapshotTable
} from 'common/interfaces/schemaDiff';
import { withJsonType } from 'common/libs/schemaDiff/compareSchemas';
import { changeKey, objectKey } from 'common/libs/schemaDiff/migrationItems';
import { foldName, namesIn, TextNames } from 'common/libs/schemaDiff/names';
import { isGeneratedName } from 'common/libs/schemaDiff/normalize';
import { renameNames } from 'common/libs/schemaDiff/renames';

import { createRelocator } from '../../schemaDiff/relocateNames';
import { QueryDialect } from './QueryDialect';

export interface MigrationInput {
   source: SchemaSnapshot;
   /** Just read: the script is for how the destination is now */
   target: SchemaSnapshot;
   /** Of the two, with the changes of name */
   diff: SchemaDiff;
   choices: MigrationChoices;
   /** Of the connection of the destination, if there is one: it can know more names than the ones of the snapshot */
   dialect?: QueryDialect;
}

export interface StatementRisk {
   name: string;
   risk: DiffRisk;
   reasons: DiffRiskReason[];
}

export interface MigrationStatement {
   sql: string;
   risks?: StatementRisk[];
   /** Views, routines and triggers: alone in their batch, and with semicolons inside */
   isModule?: boolean;
   /** Before the transaction */
   isOutside?: boolean;
}

export interface ColumnChange {
   before: SnapshotColumn;
   after: SnapshotColumn;
   /** Before a change of name */
   oldName: string;
   /** Nothing for the columns that step aside for another one */
   change?: DiffChange;
   /** Dropped and added again */
   isReplaced: boolean;
   /** Its type is the old version of one that changes */
   isRetyped?: boolean;
}

/** What has to be done to a table. The items of the source are already written for the schema of the destination */
export interface TableWork {
   object: DiffObject;
   /** In the destination, after a change of name */
   name: string;
   oldName: string;
   before: SnapshotTable;
   source: SnapshotTable;
   /** All the chosen ones */
   changes: DiffChange[];
   added: { column: SnapshotColumn; fill?: ColumnFill; change: DiffChange }[];
   changed: ColumnChange[];
   removed: { column: SnapshotColumn; change?: DiffChange }[];
   /** Of the table itself */
   properties: DiffProperty[];
   dropIndexes: SnapshotIndex[];
   addIndexes: SnapshotIndex[];
   dropChecks: SnapshotCheck[];
   addChecks: SnapshotCheck[];
   dropForeigns: SnapshotForeign[];
   addForeigns: SnapshotForeign[];
   /** Columns with something that has to step aside, by their new name: changed, replaced or removed */
   disturbed: Set<string>;
   risks: Map<DiffItem, StatementRisk>;
}

export interface ObjectWork {
   object?: DiffObject;
   type: SnapshotObjectType;
   before?: SnapshotObject;
   after?: SnapshotObject;
   /** Dropped and created again, also because something it uses changes */
   isReplaced: boolean;
   risk?: StatementRisk;
}

const CODE_TYPES: SnapshotObjectType[] = ['function', 'procedure', 'aggregate'];
const VIEW_TYPES: SnapshotObjectType[] = ['view', 'materializedView'];
/** Created after everything else, dropped before */
const LAST_TYPES: SnapshotObjectType[] = ['trigger', 'scheduler', 'synonym'];

/** The ones that each uses come first. In a circle the order is the given one */
export function sortByUse<T> (items: T[], usesOf: (item: T) => T[]): T[] {
   const sorted = new Set<T>();
   const visiting = new Set<T>();
   const visit = (item: T) => {
      if (sorted.has(item) || visiting.has(item)) return;
      visiting.add(item);
      usesOf(item).forEach(visit);
      sorted.add(item);
   };
   items.forEach(visit);
   return [...sorted];
}

const REASONS: Record<DiffRiskReason, string> = {
   nulls: 'some rows can have empty values',
   missingValues: 'the existing rows have no value for it',
   duplicates: 'some rows can have the same values',
   orphans: 'some rows can refer to others that don\'t exist',
   invalidRows: 'some rows can break the check',
   shorterType: 'some values can be too long',
   encoding: 'some characters can be missing in the new character set',
   inUse: 'other objects can be using it',
   tableRebuilt: 'the table has to be created again',
   dropTable: 'the table is deleted with its rows',
   dropColumn: 'the column is deleted with its values',
   lossyConversion: 'the values are converted with less precision',
   replacedValues: 'the values are replaced by computed ones'
};

/** A name can have a line end: the rest of it would be a statement */
export const asComments = (lines: string[]) => lines.map(line => `-- ${line.replace(/[\r\n\u2028\u2029]+/g, ' ')}`).join('\n');

/** Above a statement that can fail or that deletes data */
export function riskComments ({ risks = [] }: MigrationStatement): string {
   const lines = risks.map(({ name, risk, reasons }) => `${risk === 'losesData' ? 'LOSES DATA' : 'Can fail'} (${name}): ${reasons.map(reason => REASONS[reason]).join('; ')}`);
   return lines.length ? `${asComments(lines)}\n` : '';
}

export const words = (...texts: (string | false | null | undefined)[]) => texts.filter(Boolean).join(' ');

/**
 * Script that gives a schema the chosen differences of a comparison. It has the texts of the servers, from the snapshots,
 * and only what changes. Here is the order of the statements and what has to step aside for a change; the SQL is in the class
 * of each engine (engines/<engine>/<Engine>MigrationWriter.ts), that never connects to anything.
 */
export abstract class MigrationWriter {
   protected readonly _dialect: QueryDialect;
   protected readonly _source: SchemaSnapshot;
   protected readonly _target: SchemaSnapshot;
   protected readonly _tables: TableWork[] = [];
   protected readonly _newTables: { table: SnapshotTable; object: DiffObject }[] = [];
   protected readonly _droppedTables: { table: SnapshotTable; risk: StatementRisk }[] = [];
   protected _objects: ObjectWork[] = [];
   /** Told at the top of the script */
   readonly notes: string[] = [];
   private readonly _relocate: (sql: string) => string;
   protected readonly _isChosen: (key: string) => boolean;
   private readonly _fills: MigrationChoices['fills'];
   protected readonly _diff: SchemaDiff;

   constructor ({ source, target, diff, choices }: MigrationInput, dialect: QueryDialect) {
      this._dialect = dialect;
      this._source = source;
      this._target = target;
      this._relocate = createRelocator(source, target, name => this._id(name));
      const selected = new Set(choices.selected);
      this._isChosen = key => selected.has(key);
      this._fills = choices.fills;
      this._diff = diff;
   }

   // Names

   protected _id (name: string) {
      return this._dialect.quoteIdentifier(name);
   }

   protected _str (value: string) {
      return this._dialect.quoteString(value);
   }

   /** An object of the destination, with its schema */
   protected _ref (name: string, schema = this._target.name) {
      return `${this._id(schema)}.${this._id(name)}`;
   }

   protected _fold (name: string) {
      return foldName(this._target.client, name);
   }

   protected _ids (names: string[]) {
      return names.map(name => this._id(name)).join(', ');
   }

   protected _names (text: string, isQualified = false): TextNames {
      return namesIn(text, { client: this._target.client, schema: this._target.name }, isQualified);
   }

   private _uses (text: string | undefined, columns: Set<string>) {
      return !!text && columns.size > 0 && [...this._names(text).all].some(name => columns.has(name));
   }

   // What each engine does in its way

   /** Its type or something else that the server doesn't let change under what uses it */
   protected abstract _isDisturbed (change: ColumnChange): boolean;
   /** No ALTER does it: the column has to be dropped and added again */
   protected abstract _isReplacedColumn (before: SnapshotColumn, after: SnapshotColumn): boolean;
   /** A computed column on a changed one has to be dropped before and added again */
   protected readonly _rebuildsGenerated: 'changed' | 'renamed' | 'never' = 'changed';
   /** Indexes and checks on a disturbed column: always when it's replaced */
   protected abstract _stepsAside (item: SnapshotIndex | SnapshotCheck, work: TableWork, isIndex: boolean): boolean;

   /** A renamed column can't be in a check, in a computed column or in the condition of an index */
   protected readonly _holdsRenamed: boolean = true;

   /** A foreign key that has to step aside for something else than its columns and the key it refers to */
   protected abstract _foreignStepsAside (foreign: SnapshotForeign, work: TableWork): boolean;

   /** The table is created again with its rows: its triggers go away with the old one */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _isRebuilt (work: TableWork): boolean {
      return false;
   }

   /** The foreign keys of a table can only be written with it: it's created after the tables it refers to, and dropped before them (by the engine) */
   protected readonly _hasInlineForeigns: boolean = false;

   /** Nothing it uses can change under it */
   protected abstract _holdsWhatItUses (object: SnapshotObject): boolean;

   /** Whether an object that holds what it uses has to step aside for a change of a column */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _isInTheWay (object: SnapshotObject, change: ColumnChange): boolean {
      return true;
   }

   /** Tables that nothing that holds them can use while they change */
   protected _goneTables (): string[] {
      return this._droppedTables.map(({ table }) => table.name);
   }

   /** What an object uses, of what can go away or change */
   protected _namesOfUsed ({ definition }: SnapshotObject): TextNames {
      return this._names(definition, this._target.client === 'pg');
   }

   /** Types that take the place of the ones with the same name */
   protected _replacedTypes (): string[] {
      return [];
   }

   /** Name of the old version of a type, until nothing has it anymore */
   protected _oldTypeName (name: string) {
      const taken = [...this._target.objects, ...this._source.objects].map(object => this._fold(object.name));
      const start = `${name.slice(0, 55)}_old`;
      let old = start;
      for (let i = 2; taken.includes(this._fold(old)); i++) old = start + i;
      return old;
   }

   protected abstract _isReplacedObject (before: SnapshotObject, after: SnapshotObject): boolean;
   /** Names an object needs when it's created. Not the ones it only needs to run */
   protected _namesToCreate ({ type, definition }: SnapshotObject): Set<string> {
      return CODE_TYPES.includes(type) ? new Set() : this._names(definition).objects;
   }

   protected abstract _dropObject (work: ObjectWork): string[];
   /** Created, replaced, or changed as it is */
   protected abstract _writeObject (work: ObjectWork): MigrationStatement[];
   protected abstract _dropForeign (table: string, foreign: SnapshotForeign): string[];
   protected abstract _addForeign (table: string, foreign: SnapshotForeign): string[];
   protected abstract _dropChecks (table: string, checks: SnapshotCheck[], work: TableWork): string[];
   protected abstract _dropIndexes (table: string, indexes: SnapshotIndex[], work: TableWork): string[];
   protected abstract _renameTable (from: string, to: string): string;
   protected abstract _renameColumn (work: TableWork, change: ColumnChange): string;
   /** Without its foreign keys */
   protected abstract _createTable (table: SnapshotTable): string[];
   /** Columns, indexes, checks and properties: not the columns to remove */
   protected abstract _alterTable (work: TableWork): MigrationStatement[];
   protected abstract _dropColumns (table: string, removed: TableWork['removed']): MigrationStatement[];
   protected _dropTable (name: string): string {
      return `DROP TABLE ${this._ref(name)}`;
   }

   /** Statements before anything else */
   protected _first (): MigrationStatement[] {
      return [];
   }

   /** Statements after everything else */
   protected _last (): MigrationStatement[] {
      return [];
   }

   /** The whole text: session, transaction, separators */
   abstract script (comments: string[]): string;

   // Items of the source, for the destination

   private _movedColumn (column: SnapshotColumn): SnapshotColumn {
      return {
         ...column,
         type: this._relocate(column.type),
         ...(column.default === undefined ? {} : { default: this._relocate(column.default) }),
         ...(column.generated ? { generated: { ...column.generated, expression: this._relocate(column.generated.expression) } } : {})
      };
   }

   private _movedIndex (index: SnapshotIndex): SnapshotIndex {
      return {
         ...index,
         parts: index.parts.map(part => ({
            ...part,
            ...(part.expression === undefined ? {} : { expression: this._relocate(part.expression) }),
            ...(part.modifiers === undefined ? {} : { modifiers: this._relocate(part.modifiers) })
         })),
         ...(index.where ? { where: this._relocate(index.where) } : {})
      };
   }

   private _movedForeign (foreign: SnapshotForeign): SnapshotForeign {
      const isOwn = !foreign.refSchema || this._fold(foreign.refSchema) === this._fold(this._source.name);
      return { ...foreign, refSchema: isOwn ? undefined : foreign.refSchema };
   }

   private _movedCheck (check: SnapshotCheck): SnapshotCheck {
      return { ...check, clause: this._relocate(check.clause) };
   }

   protected _movedObject (object: SnapshotObject): SnapshotObject {
      return {
         ...object,
         definition: this._relocate(object.definition),
         ...(object.signature === undefined ? {} : { signature: this._relocate(object.signature) }),
         ...(object.properties ? { properties: Object.fromEntries(Object.entries(object.properties).map(([key, value]) => [key, this._relocate(value)])) } : {})
      };
   }

   /** Without the names chosen by the server: the destination gives its own */
   private _unnamed<T extends DiffItem & { isGeneratedName?: boolean }> (item: T, table: string, isSource: boolean): T {
      const { client } = isSource ? this._source : this._target;
      const kind = 'parts' in item ? (item.type === 'PRIMARY' ? 'primary' : 'index') : 'refTable' in item ? 'foreign' : 'check';
      const columns = 'parts' in item ? (item as unknown as SnapshotIndex).parts.map(({ column }) => column ?? null) : 'refTable' in item ? (item as unknown as SnapshotForeign).columns : [];
      return item.isGeneratedName || isGeneratedName(client, kind, table, columns, item.name) ? { ...item, name: '' } : item;
   }

   // Plan

   private _plan ({ objects }: SchemaDiff) {
      const riskOf = ({ name, risk, reasons }: DiffObject | DiffChange, more = ''): StatementRisk | undefined => risk === 'safe' ? undefined : { name: more + name, risk, reasons };

      for (const object of objects) {
         const key = objectKey(object);
         if (object.type !== 'table') {
            const isChosen = object.status !== 'equal' && this._isChosen(key);
            const before = object.target as SnapshotObject | undefined;
            let after = isChosen ? object.source && this._movedObject(object.source as SnapshotObject) : before;
            if (isChosen && before && after) {
               const has = (name: string) => object.properties.some(property => property.name === name);
               // What the comparison was asked to ignore stays as it is
               after = { ...after, name: before.name, comment: has('comment') ? after.comment : before.comment, definer: has('definer') ? after.definer : undefined };
            }
            else if (isChosen && after) after = { ...after, definer: undefined };
            this._objects.push({
               object: isChosen ? object : undefined,
               type: object.type,
               before,
               after,
               isReplaced: isChosen && !!before && !!after && this._isReplacedObject(before, after),
               risk: isChosen ? riskOf(object) : undefined
            });
         }
         else if (object.status === 'create' && this._isChosen(key)) this._newTables.push({ table: this._newTable(object.source as SnapshotTable), object });
         else if (object.status === 'drop' && this._isChosen(key)) this._droppedTables.push({ table: object.target as SnapshotTable, risk: riskOf(object) });
         else if (object.target) this._tables.push(this._tableWork(object, key, riskOf));
      }

      this._stepAside();
      const droppedTables = new Set(this._droppedTables.map(({ table }) => this._fold(table.name)));
      // They go away with it
      this._objects = this._objects.filter(({ before, after }) => !(before?.table && !after && droppedTables.has(this._fold(before.table))));
      this._objectsStepAside();
   }

   private _newTable (source: SnapshotTable): SnapshotTable {
      const table = withJsonType(source, this._source.client);
      return {
         ...table,
         columns: table.columns.map(column => this._movedColumn(column)),
         indexes: table.indexes.map(index => this._unnamed(this._movedIndex(index), table.name, true)),
         foreigns: table.foreigns.map(foreign => this._unnamed(this._movedForeign(foreign), table.name, true)),
         checks: table.checks.map(check => this._unnamed(this._movedCheck(check), table.name, true))
      };
   }

   private _tableWork (object: DiffObject, key: string, riskOf: (change: DiffChange, more: string) => StatementRisk | undefined): TableWork {
      const before = withJsonType(object.target as SnapshotTable, this._target.client);
      const chosen = object.changes.filter(change => this._isChosen(changeKey(key, change)));
      const isRenamed = chosen.some(({ kind, properties }) => kind === 'table' && properties.some(({ name }) => name === 'name'));
      const work: TableWork = {
         object,
         name: before.name,
         oldName: isRenamed ? object.targetName : before.name,
         before,
         source: object.source ? withJsonType(object.source as SnapshotTable, this._source.client) : before,
         changes: chosen,
         added: [],
         changed: [],
         removed: [],
         properties: chosen.filter(({ kind }) => kind === 'table').flatMap(({ properties }) => properties).filter(({ name }) => name !== 'name'),
         dropIndexes: [],
         addIndexes: [],
         dropChecks: [],
         addChecks: [],
         dropForeigns: [],
         addForeigns: [],
         disturbed: new Set(),
         risks: new Map()
      };
      const sourceName = work.source.name;
      for (const change of chosen) {
         const add = <T extends DiffItem>(list: T[], item: T) => {
            list.push(item);
            const risk = riskOf(change, `${work.name}.`);
            if (risk) work.risks.set(item, risk);
         };
         switch (change.kind) {
            case 'column': this._addColumnChange(work, change, changeKey(key, change)); break;
            case 'index':
               if (change.target) add(work.dropIndexes, change.target as SnapshotIndex);
               if (change.source) add(work.addIndexes, this._unnamed(this._movedIndex(change.source as SnapshotIndex), sourceName, true));
               break;
            case 'foreign':
               if (change.target) add(work.dropForeigns, change.target as SnapshotForeign);
               if (change.source) add(work.addForeigns, this._unnamed(this._movedForeign(change.source as SnapshotForeign), sourceName, true));
               break;
            case 'check':
               if (change.target) add(work.dropChecks, change.target as SnapshotCheck);
               if (change.source) add(work.addChecks, this._unnamed(this._movedCheck(change.source as SnapshotCheck), sourceName, true));
               break;
         }
      }
      return work;
   }

   private _addColumnChange (work: TableWork, change: DiffChange, key: string) {
      const before = change.target as SnapshotColumn | undefined;
      if (!change.source) {
         work.removed.push({ column: before, change });
         return;
      }
      const after = this._movedColumn(change.source as SnapshotColumn);
      if (!before) {
         const fill = this._fills[key];
         if (fill && 'nullable' in fill) after.nullable = true;
         work.added.push({ column: after, change, ...(fill && 'value' in fill ? { fill } : {}) });
         return;
      }
      const has = (name: string) => change.properties.some(property => property.name === name);
      // What the comparison was asked to ignore stays as it is
      if (!has('comment')) after.comment = before.comment;
      // The same thing written in two ways is not a change
      for (const name of ['type', 'nullable', 'autoIncrement', 'onUpdate', 'extra'] as const)
         if (!has(name)) Object.assign(after, { [name]: before[name] });
      // Without NULL also `DEFAULT NULL` goes away
      if (!has('default') && !has('autoIncrement') && !has('nullable')) after.default = before.default;
      if (!has('generated') && !has('stored')) after.generated = before.generated;
      for (const name of ['charset', 'collation'] as const)
         if (!has(name) && !(has('type') && (!before[name] || !after[name]))) after[name] = before[name];
      after.name = before.name;
      const isReplaced = this._isReplacedColumn(before, after);
      const columnChange: ColumnChange = { before, after, change, isReplaced, oldName: has('name') ? change.targetName : before.name };
      work.changed.push(columnChange);
      if (isReplaced || this._isDisturbed(columnChange)) work.disturbed.add(this._fold(after.name));
   }

   /** Indexes, checks and foreign keys on what changes: dropped before and created again as they were */
   private _stepAside () {
      const types = new Set(this._replacedTypes().map(name => this._fold(name)));
      if (types.size) {
         for (const work of this._tables) {
            for (const column of work.before.columns) {
               if (work.removed.some(removed => removed.column.name === column.name) || ![...this._names(column.type, this._target.client !== 'firebird').objects].some(name => types.has(name))) continue;
               const existing = work.changed.find(({ before }) => before.name === column.name);
               if (existing) existing.isRetyped = true;
               else work.changed.push({ before: column, after: column, oldName: column.name, isReplaced: false, isRetyped: true });
               work.disturbed.add(this._fold(column.name));
            }
         }
      }
      for (const work of this._tables) {
         const newNames = work.changed.filter(({ oldName, after }) => oldName !== after.name).map(({ after }) => this._fold(after.name));
         const renamed = new Set(this._holdsRenamed ? newNames : []);
         const blocking = new Set(this._rebuildsGenerated === 'never' ? [] : [...this._rebuildsGenerated === 'changed' ? work.disturbed : [], ...newNames]);
         if (blocking.size) {
            for (let isChanged = true; isChanged;) {
               isChanged = false;
               for (const column of work.before.columns) {
                  const name = this._fold(column.name);
                  const existing = work.changed.find(({ before }) => before.name === column.name);
                  // The values of the ones that are not computed anymore have to stay: the server refuses what it can't do
                  if (!column.generated || existing?.isReplaced || (existing && !existing.after.generated) || work.removed.some(removed => removed.column.name === column.name) || !this._uses(column.generated.expression, blocking)) continue;
                  if (existing) existing.isReplaced = true;
                  else work.changed.push({ before: column, after: column, oldName: column.name, isReplaced: true });
                  work.disturbed.add(name);
                  blocking.add(name);
                  isChanged = true;
               }
            }
         }
         const replaced = new Set(work.changed.filter(({ isReplaced }) => isReplaced).map(({ after }) => this._fold(after.name)));
         const kept = <T>(items: T[], dropped: T[]) => items.filter(item => !dropped.includes(item));

         for (const index of kept(work.before.indexes, work.dropIndexes)) {
            const names = new Set([...index.parts.map(({ column }) => column).filter(Boolean), ...index.include ?? []].map(name => this._fold(name)));
            const texts = [index.where, ...index.parts.map(({ expression }) => expression)];
            const isUsing = (columns: Set<string>) => [...columns].some(column => names.has(column)) || texts.some(text => this._uses(text, columns));
            if (!isUsing(replaced) && !texts.some(text => this._uses(text, renamed)) && !(isUsing(work.disturbed) && this._stepsAside(index, work, true))) continue;
            work.dropIndexes.push(index);
            work.addIndexes.push(this._unnamed(index, work.oldName, false));
         }
         for (const check of kept(work.before.checks, work.dropChecks)) {
            if (!this._uses(check.clause, replaced) && !this._uses(check.clause, renamed) && !(this._uses(check.clause, work.disturbed) && this._stepsAside(check, work, false))) continue;
            work.dropChecks.push(check);
            work.addChecks.push(this._unnamed(check, work.oldName, false));
         }
      }

      const byName = new Map(this._tables.map(work => [this._fold(work.name), work]));
      const isOwn = ({ refSchema }: SnapshotForeign) => !refSchema || this._fold(refSchema) === this._fold(this._target.name);
      for (const work of this._tables) {
         for (const foreign of work.before.foreigns.filter(item => !work.dropForeigns.includes(item))) {
            const parent = isOwn(foreign) ? byName.get(this._fold(foreign.refTable)) : undefined;
            const columns = foreign.refColumns.map(name => this._fold(name)).sort().join();
            const isKeyGone = parent?.dropIndexes.some(({ type, parts }) => type !== 'INDEX' && parts.map(({ column }) => this._fold(column ?? '')).sort().join() === columns);
            if (!isKeyGone && !foreign.columns.some(name => work.disturbed.has(this._fold(name))) && !foreign.refColumns.some(name => parent?.disturbed.has(this._fold(name))) &&
               !this._foreignStepsAside(foreign, work) && !(parent && this._foreignStepsAside(foreign, parent))) continue;
            work.dropForeigns.push(foreign);
            work.addForeigns.push(this._unnamed(foreign, work.oldName, false));
         }
      }
   }

   private _objectsStepAside () {
      const gone = new Set([
         ...this._replacedTypes().map(name => this._fold(name)),
         ...this._goneTables().map(name => this._fold(name)),
         ...this._objects.filter(({ isReplaced, before, after }) => isReplaced || (before && !after)).map(({ before }) => this._fold(before.name))
      ]);
      const disturbed = this._tables.map(work => ({
         table: [work.name, work.oldName].map(name => this._fold(name)),
         isRebuilt: this._isRebuilt(work),
         removed: work.removed.map(({ column }) => this._fold(column.name)),
         changed: work.changed.filter(({ after }) => work.disturbed.has(this._fold(after.name)))
      })).filter(({ isRebuilt, removed, changed }) => isRebuilt || removed.length || changed.length);
      const columnsOf = ({ removed, changed }: typeof disturbed[number], object: SnapshotObject) =>
         [...removed, ...changed.filter(change => this._isInTheWay(object, change)).flatMap(({ after, oldName }) => [this._fold(after.name), this._fold(oldName)])];
      const isOfRebuilt = ({ table }: SnapshotObject) => !!table && disturbed.some(other => other.isRebuilt && other.table.includes(this._fold(table)));
      // A view takes its triggers away with it, everywhere
      const views = new Set(this._objects.filter(({ type, before }) => before && VIEW_TYPES.includes(type)).map(({ before }) => this._fold(before.name)));
      const isOfView = ({ table }: SnapshotObject) => !!table && views.has(this._fold(table));
      const candidates = this._objects.filter(({ before, after, isReplaced }) => before && after && !isReplaced && (this._holdsWhatItUses(before) || isOfRebuilt(before) || isOfView(before)))
         .map(work => ({ work, names: this._namesOfUsed(work.before) }));

      for (let isChanged = true; isChanged;) {
         isChanged = false;
         for (const { work, names } of candidates) {
            if (work.isReplaced) continue;
            const isInTheWay = isOfRebuilt(work.before) || [...names.objects].some(name => gone.has(name)) || (work.before.table && gone.has(this._fold(work.before.table))) ||
               disturbed.some(item => (item.table.some(name => names.objects.has(name)) || item.table.includes(this._fold(work.before.table ?? ''))) &&
                  columnsOf(item, work.before).some(column => names.all.has(column)));
            if (!isInTheWay) continue;
            work.isReplaced = true;
            if (!work.object) work.after = { ...work.before, definition: renameNames(work.before.definition, this._target.client, this._newNamesIn(work.before, names)) };
            gone.add(this._fold(work.before.name));
            isChanged = true;
         }
      }
   }

   /** New names of the tables and of the columns that a text uses. Not the ones that can be of another table */
   private _newNamesIn ({ table }: SnapshotObject, names: TextNames): Map<string, string> {
      const newNames = new Map(this._tables.filter(({ name, oldName }) => name !== oldName).map(({ name, oldName }) => [oldName, name]));
      const used = this._tables.filter(({ name, oldName }) => [name, oldName].some(item => names.objects.has(this._fold(item)) || item === table));
      const allColumns = used.flatMap(({ before }) => before.columns.map(({ name }) => name));
      for (const { changed } of used)
         for (const { oldName, after } of changed) if (oldName !== after.name && !allColumns.includes(oldName)) newNames.set(oldName, after.name);
      return newNames;
   }

   /** A table as it is after its changes, for the engines that write it as a whole */
   protected _finalTable ({ name, before, source, added, changed, removed, properties, dropIndexes, addIndexes, dropForeigns, addForeigns, dropChecks, addChecks }: TableWork): SnapshotTable {
      const has = (property: string) => properties.some(other => other.name === property);
      const order = source.columns.map(column => this._fold(column.name));
      let columns = before.columns
         .filter(column => !removed.some(other => other.column.name === column.name))
         .map(column => changed.find(({ after }) => after.name === column.name)?.after ?? column);
      for (const { column } of added) {
         const before = order.slice(0, order.indexOf(this._fold(column.name)));
         const previous = before.reverse().find(other => columns.some(({ name }) => this._fold(name) === other));
         columns.splice(previous === undefined ? 0 : columns.findIndex(({ name }) => this._fold(name) === previous) + 1, 0, column);
      }
      if (has('columnOrder')) {
         const position = (column: SnapshotColumn) => order.includes(this._fold(column.name)) ? order.indexOf(this._fold(column.name)) : Infinity;
         columns = columns.map(column => ({ column, at: position(column) })).sort((a, b) => a.at === b.at ? 0 : a.at - b.at).map(({ column }) => column);
      }
      const names = Object.keys({ ...before.properties, ...source.properties });
      return {
         name,
         columns,
         indexes: [...before.indexes.filter(index => !dropIndexes.includes(index)), ...addIndexes],
         foreigns: [...before.foreigns.filter(foreign => !dropForeigns.includes(foreign)), ...addForeigns],
         checks: [...before.checks.filter(check => !dropChecks.includes(check)), ...addChecks],
         comment: has('comment') ? source.comment : before.comment,
         properties: Object.fromEntries(names.map(key => [key, (has(key) ? source : before).properties?.[key]]).filter(([, value]) => value !== undefined))
      };
   }

   // Statements

   private _objectUses (works: ObjectWork[], side: 'before' | 'after') {
      const byName = new Map<string, ObjectWork[]>();
      for (const work of works) {
         const name = this._fold(work[side].name);
         byName.set(name, [...byName.get(name) ?? [], work]);
      }
      return (work: ObjectWork) => [...this._names(work[side].definition).objects].flatMap(name => byName.get(name) ?? []).filter(other => other !== work);
   }

   /** Dropped before the tables change. The routines only if they are in the way: the tables can use them */
   protected _droppedFirst (): ObjectWork[] {
      const dropped = this._objects.filter(({ type, before, after, isReplaced }) =>
         before && (isReplaced || (!after && (LAST_TYPES.includes(type) || VIEW_TYPES.includes(type) || type === 'procedure'))));
      const names = new Set(dropped.map(({ before }) => this._fold(before.name)));
      for (let isChanged = true; isChanged;) {
         isChanged = false;
         for (const work of this._objects) {
            const { type, before, after } = work;
            if (!before || after || dropped.includes(work) || !CODE_TYPES.includes(type) || !this._holdsWhatItUses(before)) continue;
            if (![...this._namesOfUsed(before).objects].some(name => names.has(name) && name !== this._fold(before.name))) continue;
            dropped.push(work);
            names.add(this._fold(before.name));
            isChanged = true;
         }
      }
      return dropped;
   }

   private _dropStatements (): MigrationStatement[] {
      const statements: string[] = [];
      const risky: MigrationStatement[] = [];
      const dropped = this._droppedFirst();
      const last = dropped.filter(({ type }) => LAST_TYPES.includes(type));
      const others = dropped.filter(({ type }) => !LAST_TYPES.includes(type));
      for (const work of [...last, ...sortByUse(others, this._objectUses(others, 'before')).reverse()]) risky.push(...this._dropObject(work).map((sql): MigrationStatement => ({ sql, risks: work.risk ? [work.risk] : [] })));

      const droppedNames = new Set(this._droppedTables.map(({ table }) => this._fold(table.name)));
      for (const { table } of this._droppedTables) {
         for (const foreign of table.foreigns)
            if (droppedNames.has(this._fold(foreign.refTable)) && foreign.refTable !== table.name) statements.push(...this._dropForeign(table.name, foreign));
      }
      for (const { oldName, dropForeigns } of this._tables) statements.push(...dropForeigns.flatMap(foreign => this._dropForeign(oldName, foreign)));
      for (const work of this._tables) statements.push(...this._dropChecks(work.oldName, work.dropChecks, work), ...this._dropIndexes(work.oldName, work.dropIndexes, work));
      return [...risky, ...statements.map(sql => ({ sql }))];
   }

   protected _isDroppedFirst ({ generated }: SnapshotColumn, { changed }: TableWork) {
      return !!generated && (this._rebuildsGenerated === 'changed' || (this._rebuildsGenerated === 'renamed' && changed.some(({ oldName, after }) => oldName !== after.name)));
   }

   /** Computed columns that go away or are written again: the ones they use can't change under them. With the names before the changes */
   private _dropGeneratedStatements (): MigrationStatement[] {
      return this._tables.flatMap(work => {
         const { oldName, removed, changed } = work;
         const columns: TableWork['removed'] = [
            ...removed.filter(({ column }) => this._isDroppedFirst(column, work)),
            ...changed.filter(({ before, isReplaced }) => isReplaced && this._isDroppedFirst(before, work)).map(({ before, oldName: name }) => ({ column: { ...before, name } }))
         ];
         return columns.length ? this._dropColumns(oldName, columns) : [];
      });
   }

   protected _renameStatements (): MigrationStatement[] {
      return this._tables.flatMap(work => this._renamesOf(work));
   }

   protected _renamesOf (work: TableWork): MigrationStatement[] {
      return [
         ...(work.name === work.oldName ? [] : [this._renameTable(work.oldName, work.name)]),
         ...work.changed.filter(({ oldName, after }) => oldName !== after.name).map(change => this._renameColumn(work, change))
      ].map(sql => ({ sql }));
   }

   /** What new tables and columns need, then the tables. The rest is written when the tables are complete */
   private _createStatements (): { early: MigrationStatement[]; late: MigrationStatement[] } {
      const written = this._objects.filter(({ object, isReplaced, after }) => after && (object || isReplaced));
      const objects = written.filter(({ type }) => !LAST_TYPES.includes(type));
      const nodes = [
         ...objects.map(work => ({ work, name: this._fold(work.after.name), uses: this._namesToCreate(work.after) })),
         ...this._newTables.map(({ table }) => ({ table, name: this._fold(table.name), uses: this._namesOfTable(table) })),
         ...(this._hasInlineForeigns ? this._tables.filter(work => this._isRebuilt(work)).map(rebuilt => ({ rebuilt, name: this._fold(rebuilt.name), uses: this._namesOfTable(this._finalTable(rebuilt)) })) : [])
      ];
      type Node = { name: string; uses: Set<string>; work?: ObjectWork; table?: SnapshotTable; rebuilt?: TableWork };
      const byName = new Map<string, Node[]>();
      for (const node of nodes as Node[]) byName.set(node.name, [...byName.get(node.name) ?? [], node]);
      const usesOf = ({ uses }: Node) => [...uses].flatMap(name => byName.get(name) ?? []);

      const changedTables = new Set(this._tables.flatMap(({ added, changed, addChecks, addIndexes }) =>
         [...this._namesOfTable({ name: '', columns: [...added.map(({ column }) => column), ...changed.map(({ after }) => after)], indexes: addIndexes, checks: addChecks, foreigns: [] })]));
      const early = new Set((nodes as Node[]).filter(({ work, table, rebuilt, name }) => table || rebuilt || changedTables.has(name) || !(CODE_TYPES.includes(work.type) || VIEW_TYPES.includes(work.type))));
      for (const node of early) usesOf(node).forEach(other => early.add(other));

      const sorted = sortByUse(nodes as Node[], usesOf);
      const write = ({ work, table, rebuilt }: Node): MigrationStatement[] => {
         if (rebuilt) return this._alterTable(rebuilt);
         if (table) return this._createTable(table).map(sql => ({ sql }));
         // What it risks was told where it's dropped
         return this._writeObject(work).map(statement => ({ ...statement, risks: statement.risks ?? (work.isReplaced || !work.risk ? [] : [work.risk]) }));
      };
      const order = (work: ObjectWork) => Number(work.after.properties?.order ?? 0);
      const last = written.filter(({ type }) => LAST_TYPES.includes(type)).sort((a, b) => LAST_TYPES.indexOf(a.type) - LAST_TYPES.indexOf(b.type) || order(a) - order(b));
      return {
         early: sorted.filter(node => early.has(node)).flatMap(write),
         late: [...sorted.filter(node => !early.has(node)).flatMap(write), ...last.flatMap(work => this._writeObject(work))]
      };
   }

   /** What a table uses. The tables of its foreign keys only if they are written with it */
   protected _namesOfTable ({ columns, indexes, checks, foreigns }: SnapshotTable): Set<string> {
      const texts = [
         ...columns.flatMap(({ type, default: value, generated }) => [type, value, generated?.expression]),
         ...indexes.flatMap(({ parts, where }) => [where, ...parts.map(({ expression }) => expression)]),
         ...checks.map(({ clause }) => clause)
      ];
      return new Set([
         ...texts.filter(Boolean).flatMap(text => [...this._names(text).objects]),
         ...(this._hasInlineForeigns ? foreigns.map(({ refTable }) => this._fold(refTable)) : [])
      ]);
   }

   /** What the triggers of a table use: they go away with it */
   private _triggerNames (table: string) {
      return this._target.objects.filter(object => object.table === table).flatMap(({ definition }) => [...this._names(definition).objects]);
   }

   private _dropLastStatements (): MigrationStatement[] {
      const first = this._droppedFirst();
      const works = this._objects.filter(work => work.before && !work.after && !first.includes(work));
      type Node = { name: string; uses: Set<string>; write: () => MigrationStatement[] };
      const nodes: Node[] = [
         ...(this._hasInlineForeigns ? [] : this._droppedTables).map(({ table, risk }): Node => ({
            name: this._fold(table.name),
            uses: new Set([...this._namesOfTable(table), ...this._triggerNames(table.name)]),
            write: () => [{ sql: this._dropTable(table.name), risks: [risk] }]
         })),
         ...works.map((work): Node => ({
            name: this._fold(work.before.name),
            uses: this._names(work.before.definition).objects,
            write: () => this._dropObject(work).map(sql => ({ sql, risks: work.risk ? [work.risk] : [] }))
         }))
      ];
      return sortByUse(nodes, ({ name, uses }) => nodes.filter(other => other.name !== name && uses.has(other.name))).reverse().flatMap(({ write }) => write());
   }

   private _foreignStatements (): MigrationStatement[] {
      return [
         ...this._newTables.flatMap(({ table }) => table.foreigns.flatMap(foreign => this._addForeign(table.name, foreign).map(sql => ({ sql })))),
         ...this._tables.flatMap(({ name, addForeigns, risks }) => addForeigns.flatMap(foreign => this._addForeign(name, foreign).map((sql): MigrationStatement => ({ sql, risks: risks.has(foreign) ? [risks.get(foreign)] : [] }))))
      ];
   }

   /** What has something to be done, for the engines that write it as a whole */
   protected _isTouched ({ added, changed, addIndexes, dropIndexes, addChecks, dropChecks, properties }: TableWork) {
      return !!(added.length || changed.length || addIndexes.length || dropIndexes.length || addChecks.length || dropChecks.length || properties.length);
   }

   private _statements: MigrationStatement[];

   get statements (): MigrationStatement[] {
      if (!this._statements) {
         this._plan(this._diff);
         this._noteReplaced();
         const { early, late } = this._createStatements();
         this._statements = [
            ...this._first(),
            ...this._dropStatements(),
            ...this._dropGeneratedStatements(),
            ...this._renameStatements(),
            ...early,
            ...this._tables.filter(work => this._isTouched(work) && !(this._hasInlineForeigns && this._isRebuilt(work))).flatMap(work => this._alterTable(work)),
            ...this._tables.flatMap(work => {
               const left = work.removed.filter(({ column }) => !this._isDroppedFirst(column, work));
               return left.length ? this._dropColumns(work.name, left) : [];
            }),
            ...this._dropLastStatements(),
            ...this._foreignStatements(),
            ...late,
            ...this._last()
         ];
      }
      return this._statements;
   }

   /** Rows already there get the value while the column still accepts NULL */
   protected _fillStatement (table: string, { column, fill }: TableWork['added'][number]): string {
      return `UPDATE ${this._ref(table)} SET ${this._id(column.name)} = ${(fill as { value: string }).value}`;
   }

   protected _addedRisks (added: TableWork['added'], table: string): StatementRisk[] {
      return added.filter(({ fill, column }) => !fill && !column.nullable).flatMap(({ change, column }) => this._riskOf({ change, after: column }, table));
   }

   /** Objects made again: what the comparison doesn't look at goes away with the old ones */
   protected _noteReplaced () {
      const names = this._objects.filter(({ before, isReplaced, type }) => before && isReplaced && !['trigger', 'scheduler'].includes(type)).map(({ after }) => after.name);
      if (names.length) this.notes.push(`Dropped and created again, without the permissions they had: ${names.join(', ')}`);
   }

   protected _riskOf ({ change, after }: { change?: DiffChange; after: SnapshotColumn }, table: string): StatementRisk[] {
      return change && change.risk !== 'safe' ? [{ name: `${table}.${after.name}`, risk: change.risk, reasons: change.reasons }] : [];
   }
}
