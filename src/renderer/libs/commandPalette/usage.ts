/**
 * How often and how recently each palette item was used ("frecency"): the most used come first.
 * Pure functions; persistence is in usageStore.ts.
 */

export interface UsageEntry {
   count: number;
   lastUsed: number;
}

export type UsageMap = Record<string, UsageEntry>;

/** A use weighs half after a week */
export const HALF_LIFE_MS = 7 * 24 * 3600 * 1000;
export const MAX_USAGE_ENTRIES = 500;

export const frecency = (entry: UsageEntry | undefined, now: number): number => {
   if (!entry) return 0;
   return entry.count * 0.5 ** (Math.max(0, now - entry.lastUsed) / HALF_LIFE_MS);
};

export const recordUse = (map: UsageMap, id: string, now: number): UsageMap => {
   const previous = map[id];
   const result: UsageMap = { ...map, [id]: { count: (previous?.count ?? 0) + 1, lastUsed: now } };

   const ids = Object.keys(result);
   if (ids.length <= MAX_USAGE_ENTRIES) return result;

   // The item just used always stays
   const kept = ids
      .filter(key => key !== id)
      .sort((a, b) => frecency(result[b], now) - frecency(result[a], now))
      .slice(0, MAX_USAGE_ENTRIES - 1);

   return Object.fromEntries([id, ...kept].map(key => [key, result[key]]));
};
