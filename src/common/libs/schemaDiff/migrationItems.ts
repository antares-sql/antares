import { ClientCode } from 'common/interfaces/antares';
import {
   DiffChange, DiffItem, DiffObject, SchemaDiff, SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotTable
} from 'common/interfaces/schemaDiff';

import { canAlterType } from './firebirdTypes';
import { foldName, namesIn, TextNames } from './names';
import { TextContext } from './normalize';
import { isSelfReference, rebuiltTables } from './rebuiltTables';
import { isMySQL } from './tokens';

/** `notScriptable`: no statement does it. `needsOther`: it needs something that can't be done */
export type MigrationObstacle = 'notScriptable' | 'needsOther';

/** A difference that can be in the script or not */
export interface MigrationItem {
   key: string;
   object: DiffObject;
   /** Of a table that is on both sides */
   change?: DiffChange;
   /** Keys of what has to be in the script with it */
   needs: string[];
   isDefault: boolean;
   obstacle?: MigrationObstacle;
   /** It has a new name: the rest of the comparison already counts on it, so it can't be left out */
   isFixed?: boolean;
   /** The rows already there need a value for it */
   needsFill?: boolean;
}

/** Identifies an object also in another comparison of the same schemas */
export const objectKey = ({ type, name, signature = '', table = '' }: Pick<DiffObject, 'type' | 'name' | 'signature' | 'table'>) => [type, name, signature, table].join('\0');

/** `table`: key of its object */
export const changeKey = (table: string, { kind, status, name }: Pick<DiffChange, 'kind' | 'status' | 'name'>) => [table, kind, status, name].join('\0');

export const isRenamed = ({ kind, properties }: DiffChange) => ['column', 'table'].includes(kind) && properties.some(({ name }) => name === 'name');

/** Properties of a table that no statement changes */
const FIXED_PROPERTIES: Partial<Record<ClientCode, string[]>> = {
   mysql: ['versioning'],
   pg: ['partitioned', 'columnOrder'],
   mssql: ['temporal', 'inMemory', 'columnOrder'],
   firebird: ['temporary', 'externalFile']
};

/** The options of a sequence of SQL Server that ALTER SEQUENCE changes: another start would number the rows again */
const fixedSequence = (definition: string) => /^AS .*? START WITH \S+/.exec(definition)?.[0];

/** ALTER SEQUENCE of Firebird changes the rest, but a start only together with the next value */
const startOf = (sequence: DiffObject['source']) => /^START WITH \S+/.exec((sequence as SnapshotObject).definition)?.[0];

const isNotScriptable = (client: ClientCode, { type, status, name: tableName, source, target, properties }: DiffObject, change?: DiffChange): boolean => {
   const fixed = FIXED_PROPERTIES[client] ?? [];
   if (!change) {
      if (client === 'duckdb') return type === 'sequence' && status === 'change' && properties.some(({ name }) => name !== 'comment');
      if (client === 'firebird') return type === 'sequence' && status === 'change' && startOf(source) !== startOf(target);
      if (type === 'table' && status === 'create') return Object.keys((source as SnapshotTable).properties ?? {}).some(name => fixed.includes(name));
      if (type !== 'sequence' || status === 'drop') return false;
      if (client === 'mysql') return true;
      return client === 'mssql' && status === 'change' && fixedSequence((source as SnapshotObject).definition) !== fixedSequence((target as SnapshotObject).definition);
   }
   switch (change.kind) {
      case 'table': return change.properties.every(({ name }) => fixed.includes(name));
      case 'column': {
         const [before, after] = [change.target as SnapshotColumn, change.source as SnapshotColumn];
         // The server doesn't number the rows that are already there, nor a column that wasn't numbered
         if (client === 'firebird' && change.status === 'create') return !!after.autoIncrement;
         if (change.status !== 'change') return false;
         if (client === 'firebird') return (before.autoIncrement ?? '') !== (after.autoIncrement ?? '') || (!!after.autoIncrement && !canAlterType(before, after));
         if (client === 'mssql' && (before.autoIncrement ?? '') !== (after.autoIncrement ?? '')) return true;
         // Its values are nowhere, or the server doesn't let them stay
         return !!before.generated && !after.generated && (client === 'mssql' || (isMySQL(client) && !before.generated.stored));
      }
      case 'index': return client === 'mssql' && change.status !== 'drop' && /^(?:XML|SPATIAL|JSON|VECTOR)/i.test((change.source as SnapshotIndex).method ?? '');
      // The rows would have to be written again, the ones they refer to before the others: only the table editor does it
      case 'foreign': return client === 'duckdb' && change.status !== 'drop' && isSelfReference(change.source as SnapshotForeign, tableName);
      default: return false;
   }
};

/** Names a column, an index... refers to */
function itemNames (kind: DiffChange['kind'], item: DiffItem | undefined, read: (text: string) => TextNames, fold: (name: string) => string): TextNames {
   const names: TextNames = { objects: new Set(), all: new Set() };
   const add = (list: string[] = []) => list.forEach(name => names.all.add(fold(name)));
   const addText = (...texts: (string | undefined)[]) => {
      for (const text of texts.filter(Boolean)) {
         const found = read(text);
         found.objects.forEach(name => names.objects.add(name));
         found.all.forEach(name => names.all.add(name));
      }
   };
   switch (item && kind) {
      case 'column': {
         const { type, default: value, generated } = item as SnapshotColumn;
         addText(type, value, generated?.expression);
         break;
      }
      case 'index': {
         const { parts, include, where } = item as SnapshotIndex;
         add([...parts.map(({ column }) => column).filter(Boolean), ...include ?? []]);
         addText(...parts.flatMap(({ expression, modifiers }) => [expression, modifiers]), where);
         break;
      }
      case 'foreign': add((item as SnapshotForeign).columns); break;
      case 'check': addText((item as SnapshotCheck).clause); break;
   }
   return names;
}

/** Where a name can be used: a part of a table, or a whole object */
interface Use {
   key: string;
   names: TextNames;
   /** Its columns are of this table */
   table?: string;
   foreigns: SnapshotForeign[];
}

/** What a script can do for a comparison, a thing at a time, and what each one needs */
export function migrationItems ({ source, target, objects }: SchemaDiff): MigrationItem[] {
   const { client } = target;
   const contexts: { source: TextContext; target: TextContext } = { source: { client: source.client, schema: source.schema }, target: { client, schema: target.schema } };
   const fold = (name: string) => foldName(client, name);
   const reader = (side: 'source' | 'target') => (text: string) => namesIn(text, contexts[side], client === 'pg');
   const isOwn = ({ refSchema }: SnapshotForeign, side: 'source' | 'target') => !refSchema || fold(refSchema) === fold(contexts[side].schema);

   /** What an object, or a part of a table, refers to on a side */
   const useOf = (key: string, side: 'source' | 'target', object: DiffObject, change?: DiffChange): Use | null => {
      const whole = object[side];
      if (change ? !change[side] : !whole) return null;
      const names: TextNames = { objects: new Set(), all: new Set() };
      const merge = (more: TextNames) => {
         more.objects.forEach(name => names.objects.add(name));
         more.all.forEach(name => names.all.add(name));
      };
      const read = reader(side);
      const foreigns: SnapshotForeign[] = [];
      if (object.type === 'table') {
         const { columns, indexes, foreigns: keys, checks } = whole as SnapshotTable;
         const parts: [DiffChange['kind'], DiffItem[]][] = change ? [[change.kind, [change[side]]]] : [['column', columns], ['index', indexes], ['foreign', keys], ['check', checks]];
         for (const [kind, list] of parts) {
            for (const item of list) {
               merge(itemNames(kind, item, read, fold));
               if (kind === 'foreign' && isOwn(item as SnapshotForeign, side)) foreigns.push(item as SnapshotForeign);
            }
         }
         return { key, names, table: fold(whole.name), foreigns };
      }
      const { definition, signature, table } = whole as SnapshotObject;
      const isRoutine = ['function', 'procedure'].includes(object.type);
      // The body of a routine is read only when it runs, and PostgreSQL doesn't write the schema in it
      if (isRoutine && side === 'source') merge(read(signature ?? ''));
      else merge(namesIn(definition, contexts[side], isMySQL(client) ? object.type === 'view' : client === 'pg' && !isRoutine));
      if (table) names.objects.add(fold(table));
      return { key, names, foreigns };
   };

   const items: MigrationItem[] = [];
   const sources: Use[] = [];
   /** What is in the destination and changes or goes away */
   const targets: Use[] = [];
   for (const object of objects) {
      if (object.status === 'equal') continue;
      const ownKey = objectKey(object);
      const changes = object.type === 'table' && object.status === 'change' ? object.changes : [undefined];
      for (const change of changes) {
         const { status, risk, reasons } = change ?? object;
         const key = change ? changeKey(ownKey, change) : ownKey;
         const isBlocked = isNotScriptable(client, object, change);
         items.push({
            key,
            object,
            ...(change ? { change } : {}),
            needs: [],
            isDefault: risk !== 'losesData' && (change ? true : status !== 'drop'),
            ...(isBlocked ? { obstacle: 'notScriptable' as const } : {}),
            ...(change && isRenamed(change) ? { isFixed: true } : {}),
            ...(reasons.includes('missingValues') ? { needsFill: true } : {})
         });
         const [used, usedBefore] = [useOf(key, 'source', object, change), useOf(key, 'target', object, change)];
         if (used) sources.push(used);
         if (usedBefore) targets.push(usedBefore);
      }
   }

   const byKey = new Map(items.map(item => [item.key, item]));
   if (client === 'duckdb') {
      const selfReferenced = new Map(objects.filter(({ type, target: before }) => type === 'table' && (before as SnapshotTable)?.foreigns.some(foreign => isSelfReference(foreign, before.name)))
         .map(object => [fold(object.name), object]));
      const rebuilt = selfReferenced.size ? rebuiltTables({ source, target, objects } as SchemaDiff) : undefined;
      for (const item of rebuilt ? items : []) {
         for (const table of [...rebuilt([item]).tables].filter(name => selfReferenced.has(name))) {
            const object = selfReferenced.get(table);
            const foreigns = (object.target as SnapshotTable).foreigns.filter(foreign => isSelfReference(foreign, object.name));
            for (const foreign of foreigns) {
               const dropped = object.changes.find(({ kind, status, target: before }) => kind === 'foreign' && status !== 'create' && before === foreign);
               if (!dropped) item.obstacle = 'notScriptable';
               else if (dropped !== item.change) item.needs.push(changeKey(objectKey(object), dropped));
            }
         }
      }
   }
   const add = (map: Map<string, string[]>, name: string, key: string) => map.set(name, [...map.get(name) ?? [], key]);
   /** Name of a column of a table */
   const ref = (table: string, column: string) => JSON.stringify([fold(table), fold(column)]);

   // What is not there until the script makes it: whole objects, and columns of the tables on both sides
   const newObjects = new Map<string, string[]>();
   const newColumns = new Map<string, { table: string; key: string }[]>();
   const newColumnOf = new Map<string, string>();
   for (const { key, object, change } of items) {
      if (!change) {
         if (object.status === 'create' && object.type !== 'trigger') add(newObjects, fold(object.name), key);
      }
      else if (change.kind === 'table' && isRenamed(change)) add(newObjects, fold(object.name), key);
      else if (change.kind === 'column' && (change.status === 'create' || isRenamed(change))) {
         const name = fold(change.name);
         newColumns.set(name, [...newColumns.get(name) ?? [], { table: fold(object.name), key }]);
         newColumnOf.set(ref(object.name, change.name), key);
      }
   }
   for (const { key, names, table, foreigns } of sources) {
      const needs = new Set<string>();
      for (const name of names.objects) newObjects.get(name)?.forEach(other => needs.add(other));
      for (const name of names.all) {
         for (const other of newColumns.get(name) ?? [])
            if (table === undefined ? names.objects.has(other.table) : other.table === table) needs.add(other.key);
      }
      for (const { refTable, refColumns } of foreigns) {
         newObjects.get(fold(refTable))?.forEach(other => needs.add(other));
         for (const column of refColumns) if (newColumnOf.has(ref(refTable, column))) needs.add(newColumnOf.get(ref(refTable, column)));
      }
      needs.delete(key);
      byKey.get(key).needs.push(...needs);
   }

   // What uses something that goes away has to change, or to go away, with it
   const usersByName = new Map<string, Use[]>();
   const usersOfTable = new Map<string, { foreign: SnapshotForeign; key: string }[]>();
   for (const use of targets) {
      for (const name of new Set([...use.names.objects, ...use.names.all])) usersByName.set(name, [...usersByName.get(name) ?? [], use]);
      for (const foreign of use.foreigns) usersOfTable.set(fold(foreign.refTable), [...usersOfTable.get(fold(foreign.refTable)) ?? [], { foreign, key: use.key }]);
   }
   for (const { key, object, change, needs } of items) {
      const found = new Set(needs);
      if (change?.kind === 'column' && change.status === 'drop') {
         const [table, column] = [fold(object.target.name), fold(change.name)];
         for (const use of usersByName.get(column) ?? [])
            if (use.names.all.has(column) && (use.table === undefined ? use.names.objects.has(table) : use.table === table)) found.add(use.key);
         for (const { foreign, key: user } of usersOfTable.get(table) ?? [])
            if (foreign.refColumns.some(name => fold(name) === column)) found.add(user);
      }
      else if (!change && object.status === 'drop') {
         for (const use of usersByName.get(fold(object.name)) ?? []) if (use.names.objects.has(fold(object.name))) found.add(use.key);
         if (object.type === 'table') for (const { key: user } of usersOfTable.get(fold(object.name)) ?? []) found.add(user);
      }
      found.delete(key);
      byKey.get(key).needs = [...found];
   }

   // Nothing can be done without what it needs
   for (let isChanged = true; isChanged;) {
      isChanged = false;
      for (const item of items) {
         if (item.obstacle || !item.needs.some(key => byKey.get(key)?.obstacle)) continue;
         item.obstacle = 'needsOther';
         isChanged = true;
      }
   }
   return items;
}

function closure (keys: string[], next: (key: string) => string[]): Set<string> {
   const found = new Set(keys);
   for (const key of found) next(key).forEach(other => found.add(other)); // The new ones are visited too
   return found;
}

/** Selects some differences with what they need, or leaves them out with what needs them. `others`: the ones changed besides `keys` */
export function setSelected (items: MigrationItem[], selected: Set<string>, keys: string[], isSelected: boolean): { selected: Set<string>; others: string[] } {
   const byKey = new Map(items.map(item => [item.key, item]));
   const canChange = (key: string) => {
      const item = byKey.get(key);
      return !!item && !item.obstacle && !(item.isFixed && !isSelected);
   };
   const users = new Map<string, string[]>();
   if (!isSelected) for (const { key, needs } of items) for (const need of needs) users.set(need, [...users.get(need) ?? [], key]);

   const chosen = keys.filter(canChange);
   const found = closure(chosen, key => isSelected ? byKey.get(key)?.needs ?? [] : users.get(key) ?? []);
   const result = new Set(selected);
   const others: string[] = [];
   for (const key of found) {
      if (!canChange(key) || result.has(key) === isSelected) continue;
      if (isSelected) result.add(key);
      else result.delete(key);
      if (!chosen.includes(key)) others.push(key);
   }
   return { selected: result, others };
}

/** What is in the script if the user doesn't choose: nothing that deletes data, or that is only in the destination */
export function defaultSelection (items: MigrationItem[]): Set<string> {
   const selected = new Set(items.filter(({ isDefault, isFixed, obstacle }) => (isDefault || isFixed) && !obstacle).map(({ key }) => key));
   const incomplete = items.filter(({ key, needs }) => selected.has(key) && needs.some(need => !selected.has(need))).map(({ key }) => key);
   return setSelected(items, selected, incomplete, false).selected;
}
