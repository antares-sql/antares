import { AiConnectionPolicy, AiPreset } from 'common/interfaces/ai';

/** Preset values (timeouts and limits are defaults, revisited when run_query lands) */
export const AI_PRESETS: Record<Exclude<AiPreset, 'custom'>, AiConnectionPolicy> = {
   off: {
      preset: 'off',
      dataAccess: 'structureOnly',
      excludedTables: [],
      timeoutMs: 0,
      maxRows: 0,
      planCostThreshold: null,
      confirmRun: 'always'
   },
   development: {
      preset: 'development',
      dataAccess: 'allowed',
      excludedTables: [],
      timeoutMs: 60000,
      maxRows: 1000,
      planCostThreshold: null,
      confirmRun: 'destructive'
   },
   sensitive: {
      preset: 'sensitive',
      dataAccess: 'perTable',
      excludedTables: [],
      timeoutMs: 5000,
      maxRows: 200,
      planCostThreshold: null,
      confirmRun: 'always'
   }
};

/** Full policy of a connection: missing = off; a partial policy is merged over its preset (custom over sensitive) */
export function resolveAiPolicy (policy?: Partial<AiConnectionPolicy>): AiConnectionPolicy {
   const preset = policy?.preset ?? 'off';
   const base = AI_PRESETS[preset === 'custom' ? 'sensitive' : preset] ?? AI_PRESETS.off;
   const merged = { ...base, ...policy, preset };

   return { ...merged, excludedTables: [...(merged.excludedTables ?? [])] };
}

export const isAiEnabled = (policy: AiConnectionPolicy) => policy.preset !== 'off';

/**
 * Whether a bare name (from a query or a plan, without its schema) may be a hidden table: the table part of every
 * excluded entry counts, whatever its schema. On doubt the name is hidden.
 */
export function isExcludedTableName (policy: AiConnectionPolicy, name: string): boolean {
   const wanted = name.toLowerCase();
   return policy.excludedTables.some(entry => entry.trim().toLowerCase().split('.').pop() === wanted);
}

/** Case-insensitive on purpose: on doubt the table is hidden */
export function isTableExcluded (policy: AiConnectionPolicy, schema: string, table: string): boolean {
   const name = table.toLowerCase();
   const qualified = `${(schema ?? '').toLowerCase()}.${name}`;

   return policy.excludedTables.some(entry => {
      const e = entry.trim().toLowerCase();
      return e.includes('.') ? e === qualified : e === name;
   });
}
