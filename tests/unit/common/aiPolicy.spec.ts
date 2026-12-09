import { describe, expect, it } from 'vitest';

import { isAiEnabled, isTableExcluded, resolveAiPolicy } from '../../../src/common/libs/aiPolicy';

describe('AI connection policy', () => {
   it('defaults to off', () => {
      const policy = resolveAiPolicy(undefined);
      expect(policy.preset).toBe('off');
      expect(isAiEnabled(policy)).toBe(false);
   });

   it('custom merges over sensitive', () => {
      const policy = resolveAiPolicy({ preset: 'custom', maxRows: 50 });
      expect(policy.preset).toBe('custom');
      expect(policy.maxRows).toBe(50);
      expect(policy.timeoutMs).toBe(5000);
      expect(policy.dataAccess).toBe('perTable');
      expect(isAiEnabled(policy)).toBe(true);
   });

   it('development preset values', () => {
      const policy = resolveAiPolicy({ preset: 'development' });
      expect(policy).toMatchObject({ dataAccess: 'allowed', timeoutMs: 60000, maxRows: 1000, confirmRun: 'destructive' });
   });

   it('schema-qualified exclusion', () => {
      const policy = resolveAiPolicy({ preset: 'development', excludedTables: ['shop.users'] });
      expect(isTableExcluded(policy, 'shop', 'users')).toBe(true);
      expect(isTableExcluded(policy, 'crm', 'users')).toBe(false);
   });

   it('bare exclusion matches every schema', () => {
      const policy = resolveAiPolicy({ preset: 'development', excludedTables: ['users'] });
      expect(isTableExcluded(policy, 'crm', 'users')).toBe(true);
      expect(isTableExcluded(policy, 'crm', 'orders')).toBe(false);
   });

   it('matches case-insensitively', () => {
      const policy = resolveAiPolicy({ preset: 'development', excludedTables: ['public.Users'] });
      expect(isTableExcluded(policy, 'PUBLIC', 'users')).toBe(true);
   });

   it('does not share the excluded list between resolved policies', () => {
      const a = resolveAiPolicy({ preset: 'development' });
      a.excludedTables.push('x');
      expect(resolveAiPolicy({ preset: 'development' }).excludedTables).toEqual([]);
   });
});
