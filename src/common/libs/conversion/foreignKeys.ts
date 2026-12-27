/** A cascade of a foreign key, from the referenced table to the one with the key */
interface Cascade { from: string; to: string }

const NO_ACTION = 'NO ACTION';

/**
 * SQL Server: from a table, the cascades of an action reach every other one by a single way, and never come back.
 * Tells whether a new cascade respects it, given the ones already accepted.
 */
export function isSinglePath (cascades: Cascade[], { from, to }: Cascade): boolean {
   const reach = (start: string, next: (cascade: Cascade) => string, previous: (cascade: Cascade) => string) => {
      const found = new Set([start]);
      for (const table of found)
         cascades.filter(cascade => previous(cascade) === table).forEach(cascade => found.add(next(cascade)));
      return found;
   };
   const above = reach(from, cascade => cascade.from, cascade => cascade.to);
   const below = reach(to, cascade => cascade.to, cascade => cascade.from);
   if (above.has(to)) return false;
   return ![...above].some(table => [...reach(table, cascade => cascade.to, cascade => cascade.from)].some(reached => below.has(reached)));
}

/** Which actions of the foreign keys, in order, have to become NO ACTION */
export class CascadePaths {
   private readonly _accepted = { onUpdate: [] as Cascade[], onDelete: [] as Cascade[] };

   accept (event: 'onUpdate' | 'onDelete', action: string, cascade: Cascade): boolean {
      if (action === NO_ACTION) return true;
      if (!isSinglePath(this._accepted[event], cascade)) return false;
      this._accepted[event].push(cascade);
      return true;
   }
}

/** Tables with the referenced ones first. `cut`: keys to leave out, as they close a cycle */
export function sortByReferences<T extends { name: string }> (tables: T[], references: { table: string; refTable: string }[]): { sorted: T[]; cut: typeof references } {
   const sorted: T[] = [];
   const state = new Map<string, 'open' | 'done'>();
   const cut: typeof references = [];

   const visit = (table: T) => {
      state.set(table.name, 'open');
      for (const reference of references) {
         if (reference.table !== table.name || reference.refTable === table.name) continue;
         const parent = tables.find(({ name }) => name === reference.refTable);
         if (!parent) continue;
         if (state.get(parent.name) === 'open') cut.push(reference);
         else if (!state.has(parent.name)) visit(parent);
      }
      state.set(table.name, 'done');
      sorted.push(table);
   };
   for (const table of tables)
      if (!state.has(table.name)) visit(table);
   return { sorted, cut };
}
