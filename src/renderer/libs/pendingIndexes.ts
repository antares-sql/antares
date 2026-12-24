/**
 * A table settings tab to open on its indexes (from a full scan in the plan of a query): asked before the tab opens,
 * taken once by the tab when its fields are loaded.
 */
const pending = new Set<string>();

const key = (uid: string, schema: string, table: string) => JSON.stringify([uid, schema, table]);

export const requestIndexes = (uid: string, schema: string, table: string) => {
   pending.add(key(uid, schema, table));
};

/** True once, for the tab asked */
export const takeIndexesRequest = (uid: string, schema: string, table: string) => pending.delete(key(uid, schema, table));
