/**
 * The plan given to the AI agent: values removed from conditions (they can come from rows or from the query), no
 * plan that reads a table hidden from the agent, real rows only when the connection lets it see data.
 */
import { describe, expect, it } from 'vitest';

import { PlanNode, QueryPlan } from '../../../src/common/interfaces/explain';
import { AGENT_PLAN_MAX_STEPS, planForAgent, withoutValues } from '../../../src/common/libs/explain/forAgent';

const step = (operation: string, extra: Partial<PlanNode> = {}, children: PlanNode[] = []): PlanNode => ({ operation, details: [], children, ...extra });

describe('values removed', () => {
   it('replaces strings, numbers and binary values, keeping names and parameters', () => {
      expect(withoutValues('(customer_id = 42) AND (name = \'O\'\'Brien\'::text)')).toBe('(customer_id = ?) AND (name = ?::text)');
      expect(withoutValues('[o].[total] > (1.5e3) AND [o].[code] = N\'x\' OR b = 0xFF')).toBe('[o].[total] > (?) AND [o].[code] = ? OR b = ?');
      expect(withoutValues('t1.c2 = $1 AND RDB$PRIMARY507 AND -7 < x')).toBe('t1.c2 = $1 AND RDB$PRIMARY507 AND ? < x');
      expect(withoutValues('"col 1" = E\'a\\\\b\'')).toBe('"col 1" = ?');
      expect(withoutValues('date > DATE \'2024-01-01\'')).toBe('date > DATE ?');
   });
});

describe('plan for the agent', () => {
   const plan: QueryPlan = {
      analyzed: true,
      executionTime: 12.5,
      root: step('Hash Join', { cost: 100, estimatedRows: 50, actualRows: 48, actualTime: 12, loops: 1, details: [{ label: 'Hash Cond', value: '(o.customer_id = c.id)' }] }, [
         step('Seq Scan', { object: 'orders o', estimatedRows: 1000, actualRows: 990, details: [{ label: 'Filter', value: '(status = \'shipped\')' }] }),
         step('Index Scan on c using customers_pkey (id = 7)', { object: 'customers c', index: 'customers_pkey' })
      ])
   };

   it('keeps the shape, the numbers of the planner and the timings, without values', () => {
      const result = planForAgent(plan, { hidden: () => false, rows: true });
      expect(result).toEqual({
         analyzed: true,
         executionTimeMs: 12.5,
         root: {
            operation: 'Hash Join',
            estimatedRows: 50,
            cost: 100,
            actualRows: 48,
            timeMs: 12,
            loops: 1,
            details: { 'Hash Cond': '(o.customer_id = c.id)' },
            children: [
               { operation: 'Seq Scan', object: 'orders o', estimatedRows: 1000, actualRows: 990, details: { Filter: '(status = ?)' } },
               { operation: 'Index Scan on c using customers_pkey (id = ?)', object: 'customers c', index: 'customers_pkey' }
            ]
         }
      });
   });

   it('leaves out the real rows when the agent may not see data', () => {
      const result = planForAgent(plan, { hidden: () => false, rows: false });
      expect(JSON.stringify(result)).not.toContain('actualRows');
      expect(result.root.timeMs).toBe(12);
   });

   it('gives nothing when a step reads a hidden table, by its name or alias words', () => {
      expect(planForAgent(plan, { hidden: name => name.toLowerCase() === 'customers', rows: true })).toBeNull();
      expect(planForAgent(plan, { hidden: name => name === 'customers_pkey', rows: true })).toBeNull();
      expect(planForAgent(plan, { hidden: name => name === 'payments', rows: true })).not.toBeNull();
   });

   it('cuts a huge plan, saying so', () => {
      const wide: QueryPlan = { analyzed: false, root: step('Append', {}, Array.from({ length: AGENT_PLAN_MAX_STEPS + 50 }, (_, i) => step('Seq Scan', { object: `part_${i}` }))) };
      const result = planForAgent(wide, { hidden: () => false, rows: true });
      expect(result.truncated).toBe(true);
      expect(result.root.children.length).toBe(AGENT_PLAN_MAX_STEPS - 1);
   });
});

describe('plan for the agent: names it cannot place', () => {
   const viaView: QueryPlan = { analyzed: false, root: step('Full table scan', { object: 'x' }) };

   it('gives nothing when a step reads an object that is neither a known table nor a name of the query (an alias inside a view)', () => {
      const known = (name: string) => ['v_sales'].includes(name.toLowerCase());
      expect(planForAgent(viaView, { hidden: () => false, rows: true, known })).toBeNull();
      expect(planForAgent({ analyzed: false, root: step('Seq Scan', { object: 'V_SALES' }) }, { hidden: () => false, rows: true, known })).not.toBeNull();
   });

   it('every word of the object counts (Firebird: view and alias inside it)', () => {
      const known = (name: string) => ['v', 'orders', 'o'].includes(name.toLowerCase());
      expect(planForAgent({ analyzed: false, root: step('Full table scan', { object: 'V T' }) }, { hidden: () => false, rows: true, known })).toBeNull();
      expect(planForAgent({ analyzed: false, root: step('Full table scan', { object: 'orders o' }) }, { hidden: () => false, rows: true, known })).not.toBeNull();
   });

   it('names made by the engine (<derived2>, (subquery-1)) are not objects of the user', () => {
      const known = () => false;
      expect(planForAgent({ analyzed: false, root: step('Materialize', { object: '<derived2>' }) }, { hidden: () => false, rows: true, known })).not.toBeNull();
      expect(planForAgent({ analyzed: false, root: step('Co-routine', { object: '(subquery-1)' }) }, { hidden: () => false, rows: true, known })).not.toBeNull();
   });
});

describe('plan for the agent: tables with spaces', () => {
   it('a known table with spaces and its alias is placed', () => {
      const known = (name: string) => ['order items', 'o'].includes(name.toLowerCase());
      expect(planForAgent({ analyzed: false, root: step('Seq Scan', { object: 'order items o' }) }, { hidden: () => false, rows: true, known })).not.toBeNull();
   });
});
