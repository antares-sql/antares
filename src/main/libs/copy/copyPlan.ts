import { ClientCode, SchemaInfos, TriggerInfos } from 'common/interfaces/antares';
import { conflictKey, CopyConflict, CopyObjectType, CopyTable } from 'common/interfaces/copy';

/** Part of the structure of a schema compared by a copy: some engines have more kinds of objects than others */
type Structure = Pick<SchemaInfos, 'tables'> & Partial<Pick<SchemaInfos, 'functions' | 'procedures' | 'triggers' | 'schedulers' | 'sequences'>> & {
   triggerFunctions?: { name: string }[];
};

export interface CopyPlan {
   conflicts: CopyConflict[];
   /** Tables of the source left out */
   excludedTables: string[];
   /** The ones the destination doesn't have either: nothing can refer to them */
   missingTables: string[];
}

interface CopySelection {
   tables: CopyTable[];
   includes: Record<string, boolean>;
   /** Sequences created by the copy, for the engines that have them in the structure */
   sequences?: string[];
}

/**
 * Names are compared without case where the server can do it: a conflict too many is only a question to the user,
 * one missed loses an object, as the script of the views and routines replaces them.
 */
const sameName = (client: ClientCode) => {
   const isExact = client === 'pg' || client === 'firebird';
   const normalize = (name: string) => isExact ? name : name.toLowerCase();
   return (a: string, b: string) => normalize(a) === normalize(b);
};

/** What of the destination has the name of something to copy */
export function planCopy (source: Structure, target: Structure, { tables, includes, sequences = [] }: CopySelection, client: ClientCode): CopyPlan {
   const same = sameName(client);
   const isIn = (list: string[], name: string) => list.some(item => same(item, name));
   const names = (list: { name: string }[] | undefined) => (list ?? []).map(({ name }) => name);

   const isTable = ({ type }: { type: string }) => type === 'table';
   const selected = tables.filter(({ includeStructure }) => includeStructure).map(({ table }) => table);
   const views = includes.views ? names(source.tables.filter(table => !isTable(table))) : [];
   const conflicts: CopyConflict[] = [];

   // Tables and views share their names
   for (const { name, type } of target.tables) {
      const targetType: CopyObjectType = isTable({ type }) ? 'table' : 'view';
      if (isIn(targetType === 'table' ? selected : views, name)) conflicts.push({ type: targetType, name });
      else if (isIn(targetType === 'table' ? views : selected, name)) {
         throw new Error(targetType === 'table'
            ? `"${name}" is a table in the destination and a view in the source: rename or remove one of them`
            : `"${name}" is a view in the destination and a table in the source: rename or remove one of them`);
      }
   }

   const add = (type: CopyObjectType, copied: string[], existing: string[]) => {
      for (const name of existing)
         if (isIn(copied, name)) conflicts.push({ type, name });
   };
   if (includes.functions) add('function', names(source.functions), names(target.functions));
   if (includes.triggers) add('function', names(source.triggerFunctions), names(target.triggerFunctions));
   if (includes.routines) add('procedure', names(source.procedures), names(target.procedures));
   if (includes.schedulers) add('scheduler', names(source.schedulers), names(target.schedulers));
   add('sequence', sequences, names(target.sequences));

   if (includes.triggers) {
      // The ones of a replaced table are dropped with it
      const replaced = conflicts.filter(({ type }) => type === 'table').map(({ name }) => name);
      const copied = (source.triggers ?? []).filter(({ table }: TriggerInfos) => !table || isIn(selected, table) || isIn(views, table));
      add('trigger', names(copied), names((target.triggers ?? []).filter(({ table }) => !table || !isIn(replaced, table))));
   }

   const excludedTables = names(source.tables.filter(isTable)).filter(name => !selected.includes(name));
   const existing = names(target.tables.filter(isTable));
   return {
      conflicts: conflicts.filter((conflict, i) => conflicts.findIndex(other => conflictKey(other) === conflictKey(conflict)) === i),
      excludedTables,
      missingTables: excludedTables.filter(name => !isIn(existing, name))
   };
}

/** Types, domains, sequences... used as they are in the destination: an error if one is another thing there */
export function reusedObjects (source: Record<string, string>, target: Record<string, string>): string[] {
   return Object.keys(source).filter(name => name in target).map(name => {
      if (source[name] !== target[name])
         throw new Error(`The ${name.replace(' ', ' "')}" of the destination is different from the one of the source: rename or remove one of them`);
      return name;
   });
}
