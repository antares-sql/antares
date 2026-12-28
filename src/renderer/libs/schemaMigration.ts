import { DiffRename, SchemaDiff } from 'common/interfaces/schemaDiff';
import { defaultSelection, MigrationItem, objectKey, setSelected } from 'common/libs/schemaDiff/migrationItems';
import { proposeRenames, RenameProposal } from 'common/libs/schemaDiff/renames';

/** What the user took in or left out, by key: it's kept when the schemas are compared again */
export type SelectionChoices = Map<string, boolean>;

/** The proposed selection with the choices of the user */
export function restoredSelection (items: MigrationItem[], choices: SelectionChoices): Set<string> {
   const keys = (isSelected: boolean) => [...choices].filter(([, value]) => value === isSelected).map(([key]) => key);
   const { selected } = setSelected(items, defaultSelection(items), keys(true), true);
   return setSelected(items, selected, keys(false), false).selected;
}

/** `others`: changed too, as they need these or are needed by them */
export function toggled (items: MigrationItem[], selected: Set<string>, choices: SelectionChoices, keys: string[], isSelected: boolean): { choices: SelectionChoices; others: string[] } {
   const { selected: result, others } = setSelected(items, selected, keys, isSelected);
   const changed = [...isSelected ? result : selected].filter(key => selected.has(key) !== result.has(key));
   return { choices: new Map([...choices, ...changed.map((key): [string, boolean] => [key, isSelected])]), others };
}

export interface SelectionState {
   state: 'all' | 'some' | 'none';
   /** There is nothing to choose: it can't be in the script, or it can't be left out */
   isLocked: boolean;
}

export function selectionState (items: MigrationItem[], selected: Set<string>): SelectionState {
   const found = items.filter(({ key }) => selected.has(key)).length;
   return {
      state: !found ? 'none' : found === items.length ? 'all' : 'some',
      isLocked: items.every(({ obstacle, isFixed }) => obstacle || isFixed)
   };
}

export function itemsByObject (items: MigrationItem[]): Map<string, MigrationItem[]> {
   const byObject = new Map<string, MigrationItem[]>();
   for (const item of items) {
      const key = objectKey(item.object);
      const list = byObject.get(key);
      if (list) list.push(item);
      else byObject.set(key, [item]);
   }
   return byObject;
}

/** By key of the object, only the ones with differences */
export const objectStates = (items: MigrationItem[], selected: Set<string>): Map<string, SelectionState> =>
   new Map([...itemsByObject(items)].map(([key, list]) => [key, selectionState(list, selected)]));

// Changes of name

type Renamed = Pick<DiffRename, 'kind' | 'table' | 'to'>;

const isSameThing = (a: Renamed, b: Renamed) => a.kind === b.kind && a.table === b.table && a.to === b.to;

/** With an empty `from` the thing is a new one */
export function withRename (renames: DiffRename[], { kind, table, to }: Renamed, from: string): DiffRename[] {
   const others = renames.filter(rename => !isSameThing(rename, { kind, table, to }) && !(rename.kind === kind && rename.table === table && rename.from === from));
   return from ? [...others, { kind, ...(table === undefined ? {} : { table }), from, to }] : others;
}

export function swappedRenames (renames: DiffRename[]): DiffRename[] {
   const oldTables = new Map(renames.filter(({ kind }) => kind === 'table').map(({ from, to }) => [to, from]));
   return renames.map(({ kind, table, from, to }) => ({ kind, ...(table === undefined ? {} : { table: oldTables.get(table) ?? table }), from: to, to: from }));
}

export interface RenameChoice extends RenameProposal {
   /** The old name, empty for a new thing */
   chosen: string;
}

/** What could have a new name, and what the user said that has it. By name: nothing moves when one is chosen */
export function renamesOf (diff: SchemaDiff, renames: DiffRename[]): RenameChoice[] {
   const proposals = proposeRenames(diff);
   return [
      ...renames.map(({ kind, table, from, to }): RenameChoice => ({ kind, ...(table === undefined ? {} : { table }), to, from: [from], chosen: from })),
      ...proposals.filter(proposal => !renames.some(rename => isSameThing(rename, proposal))).map(proposal => ({ ...proposal, chosen: '' }))
   ].sort((a, b) => (a.table ?? a.to).localeCompare(b.table ?? b.to) || a.to.localeCompare(b.to));
}

/** Proposed for the file of the script */
export const scriptFileName = (schema: string) => [...schema.split(/[^\p{L}\p{N}_-]+/u).filter(Boolean), 'migration.sql'].join('_');
