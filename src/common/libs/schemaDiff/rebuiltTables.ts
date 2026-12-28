import { DiffChange, DiffObject, SchemaDiff, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';

import { namesIn } from './names';

/** What has to be created again for some changes, in lower case */
export interface Rebuilt {
   /** With their rows */
   tables: Set<string>;
   types: Set<string>;
}

const fold = (name: string) => name.toLowerCase();

/** The text of a type as the columns have it, that is without its name */
export const typeText = ({ definition }: Pick<SnapshotObject, 'definition'>) => definition.replace(/^ENUM \(/, 'ENUM(');

export const isSelfReference = ({ refTable }: SnapshotForeign, table: string) => fold(refTable) === fold(table);

const hasChanged = ({ properties }: DiffObject | DiffChange, except: string[]) => properties.some(({ name }) => !except.includes(name));

/** Whether ALTER TABLE does nothing for a change. DuckDB refuses most of them if anything else is on the table */
function isRebuiltBy (change: DiffChange, before: SnapshotTable, isReferenced: boolean): boolean {
   const { kind, status, source, target, properties } = change;
   const canMove = (column?: string) => !isReferenced && !before.checks.length && !before.columns.some(({ generated }) => generated) &&
      !before.indexes.some(({ isConstraint, parts }) => !isConstraint || parts.some(part => part.column === column)) && !before.foreigns.some(({ columns }) => columns.includes(column));
   switch (kind) {
      case 'foreign':
      case 'check': return true;
      case 'index': return [source, target].some(index => (index as SnapshotIndex)?.isConstraint);
      case 'table': return hasChanged(change, ['name', 'comment']) || (properties.some(({ name }) => name === 'name') && !canMove());
      case 'column': {
         const [old, column] = [target as SnapshotColumn, source as SnapshotColumn];
         if (status === 'create') return !column.nullable || !!column.generated;
         if (status === 'drop') return !canMove(old.name);
         if (!hasChanged(change, ['default', 'comment'])) return false;
         return hasChanged(change, ['name', 'type', 'nullable', 'default', 'comment']) || !!old.collation || !canMove(old.name);
      }
   }
}

/**
 * Tables that a migration script for DuckDB has to create again. A table can't be dropped while a foreign key refers to it,
 * nor a type or a macro that a table uses: what uses them is created again too. Shared by the window, that says what can't be
 * done, and by the writer of the script.
 */
export function rebuiltTables ({ target: { client, schema }, objects }: SchemaDiff): (chosen: { object: DiffObject; change?: DiffChange }[]) => Rebuilt {
   const tables = objects.filter(({ type, target }) => type === 'table' && target).map(({ target }) => target as SnapshotTable);
   const types = objects.filter(({ type, target }) => type === 'type' && target).map(({ target }) => target as SnapshotObject);
   const children = new Map<string, string[]>();
   for (const { name, foreigns } of tables)
      for (const { refTable } of foreigns) children.set(fold(refTable), [...children.get(fold(refTable)) ?? [], fold(name)]);

   return chosen => {
      const found: Rebuilt = { tables: new Set(), types: new Set() };
      for (const { object, change } of chosen) {
         if (change) {
            const before = object.target as SnapshotTable;
            if (isRebuiltBy(change, before, children.has(fold(before.name)))) found.tables.add(fold(before.name));
            continue;
         }
         const before = object.target as SnapshotObject;
         if (!before || (object.status === 'change' && !hasChanged(object, ['comment']))) continue;
         if (object.type === 'type') {
            const text = typeText(before);
            types.filter(type => typeText(type).includes(text)).forEach(({ name }) => found.types.add(fold(name)));
            tables.filter(({ columns }) => columns.some(({ type }) => type.includes(text))).forEach(({ name }) => found.tables.add(fold(name)));
         }
         else if (object.type === 'function') {
            const name = fold(before.name);
            const uses = (text?: string) => !!text && fold(text).includes(name) && namesIn(text, { client, schema }, false).all.has(name);
            tables.filter(({ columns, checks, indexes }) =>
               columns.some(({ default: value, generated }) => uses(value) || uses(generated?.expression)) || checks.some(({ clause }) => uses(clause)) ||
               indexes.some(({ parts }) => parts.some(({ expression }) => uses(expression)))
            ).forEach(({ name: table }) => found.tables.add(fold(table)));
         }
      }
      for (const table of found.tables) children.get(table)?.forEach(child => found.tables.add(child)); // The new ones are visited too
      return found;
   };
}
