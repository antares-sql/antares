/**
 * "Explain query" in the query tab: what is explained, an EXPLAIN written by hand recognized from its result, and the
 * steps that take most of the query.
 */
import { querySplitter } from 'common/libs/sqlScanner';
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { QueryPlan } from '../../../src/common/interfaces/explain';
import { agentPlanOf, comparablePlans, comparePlans, costliestNodes, explainTarget, isFullScan, mentions, planFromResult, planNodes, schemasOfQuery, selfMeasure, selfShare, tableOfStep } from '../../../src/renderer/libs/explain';

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, '../../fixtures/explain', name), 'utf8');
const split = (sql: string) => querySplitter(sql, 'pg');

describe('explainTarget', () => {
   it('the selection, else the query at the cursor, without the semicolon', () => {
      expect(explainTarget('SELECT 1;', 'SELECT 2', split)).toEqual({ query: 'SELECT 1' });
      expect(explainTarget('  ', 'SELECT 2;', split)).toEqual({ query: 'SELECT 2' });
   });

   it('asks to pick one when the selection has several queries, says when there is none', () => {
      expect(explainTarget('SELECT 1; SELECT 2;', '', split)).toEqual({ problem: 'several' });
      expect(explainTarget('', '', split)).toEqual({ problem: 'none' });
   });
});

describe('planFromResult', () => {
   it('recognizes the plans of the engines in a one-cell result', () => {
      expect(planFromResult([{ name: 'QUERY PLAN' }], [[JSON.parse(fixture('pg.json'))]]).root.operation).toBe('Limit');
      expect(planFromResult([{ name: 'EXPLAIN' }], [{ EXPLAIN: fixture('mysql.json') }]).root.operation).toBe('Sort');
      expect(planFromResult([{ name: 'ANALYZE' }], [[fixture('maria-analyze.json')]]).analyzed).toBe(true);
      expect(planFromResult([{ name: 'EXPLAIN' }], [[fixture('mysql-analyze.tree')]]).root.operation).toBe('Limit');
   });

   it('recognizes the steps of EXPLAIN QUERY PLAN of SQLite', () => {
      const fields = ['id', 'parent', 'notused', 'detail'].map(name => ({ name }));
      const plan = planFromResult(fields, [{ id: 3, parent: 0, notused: 0, detail: 'SCAN tracks' }, { id: 5, parent: 0, notused: 0, detail: 'USE TEMP B-TREE FOR ORDER BY' }]);
      expect(plan.root.children.map(node => node.operation)).toEqual(['Full table scan', 'Sort (temporary B-tree)']);
      expect(planFromResult(fields, [])).toBeNull();
   });

   it('recognizes the JSON plans of DuckDB, and leaves its default boxes to the grid', () => {
      const fields = [{ name: 'explain_key' }, { name: 'explain_value' }];
      expect(planFromResult(fields, [{ explain_key: 'physical_plan', explain_value: fixture('duckdb.json') }]).root.operation).toBe('Top N');
      expect(planFromResult(fields, [['analyzed_plan', fixture('duckdb-analyze.json')]]).analyzed).toBe(true);
      expect(planFromResult(fields, [{ explain_key: 'physical_plan', explain_value: '┌───────────┐\n│ PROJECTION │' }])).toBeNull();
   });

   it('recognizes the Showplan XML of SQL Server (SET STATISTICS XML ON written by hand)', () => {
      const plan = planFromResult([{ name: 'Microsoft SQL Server 2005 XML Showplan' }], [{ 'Microsoft SQL Server 2005 XML Showplan': fixture('sqlserver-analyze.xml') }]);
      expect(plan).toMatchObject({ analyzed: true, root: { operation: 'Sort' } });
   });

   it('reads the name of the column from its alias, as mysql2 gives it', () => {
      expect(planFromResult([{ name: '', alias: 'EXPLAIN' }], [{ '.EXPLAIN': fixture('mysql.json') }]).root.operation).toBe('Sort');
   });

   it('leaves any other result to the grid', () => {
      expect(planFromResult([{ name: 'QUERY PLAN' }], [['Seq Scan on film  (cost=0.00..64.00 rows=1000 width=4)']])).toBeNull();
      expect(planFromResult([{ name: 'EXPLAIN' }], [['not a plan']])).toBeNull();
      expect(planFromResult([{ name: 'id' }, { name: 'name' }], [[1, 'a']])).toBeNull();
      expect(planFromResult([{ name: 'QUERY PLAN' }], [['{broken']])).toBeNull();
   });
});

describe('costliest steps', () => {
   const node = (operation: string, cost: number, children: QueryPlan['root'][] = []) => ({ operation, cost, details: [] as [], children });
   const plan: QueryPlan = {
      analyzed: false,
      root: node('Limit', 100, [node('Sort', 98, [node('Hash Join', 90, [node('Seq Scan big', 70), node('Seq Scan small', 5)])])])
   };

   it('measures each step without its children', () => {
      expect(planNodes(plan.root).map(n => selfMeasure(plan, n))).toEqual([2, 8, 15, 70, 5]);
      expect(selfShare(plan, plan.root.children[0].children[0].children[0])).toBeCloseTo(0.7);
   });

   it('ranks the steps that take at least a tenth of the query, the costliest first', () => {
      expect(costliestNodes(plan).map(n => n.operation)).toEqual(['Seq Scan big', 'Hash Join']);
   });

   it('uses the real times when the query ran', () => {
      const analyzed = parseRecorded();
      expect(costliestNodes(analyzed).length).toBeGreaterThan(0);
      expect(costliestNodes(analyzed).every(n => n.actualTime !== undefined)).toBe(true);
   });
});

function parseRecorded () {
   return planFromResult([{ name: 'QUERY PLAN' }], [[JSON.parse(fixture('pg-analyze.json'))]]);
}

describe('mentions', () => {
   it('finds a name in the operation only as a whole word', () => {
      expect(mentions('Seq Scan on film', 'film')).toBe(true);
      expect(mentions('Index Scan using film_pkey on film f', 'film_pkey')).toBe(true);
      expect(mentions('Full table scan', 'c')).toBe(false);
      expect(mentions('Table scan on <temporary>', '<temporary>')).toBe(true);
      expect(mentions('Seq Scan on films', 'film')).toBe(false);
   });
});

describe('before and after', () => {
   const step = (operation: string, extra: Partial<QueryPlan['root']> = {}, children: QueryPlan['root'][] = []): QueryPlan['root'] =>
      ({ operation, details: [], children, ...extra });
   const scanPlan: QueryPlan = {
      analyzed: false,
      root: step('Hash Join', { cost: 100 }, [step('Seq Scan', { object: 'film f', cost: 80 }), step('Seq Scan', { object: 'language l', cost: 5 })])
   };
   const indexPlan: QueryPlan = {
      analyzed: false,
      root: step('Hash Join', { cost: 20 }, [step('Index Scan', { object: 'film f', index: 'idx_title', cost: 4 }), step('Seq Scan', { object: 'language l', cost: 5 })])
   };

   it('marks the steps that are new and the ones no longer there, and the totals', () => {
      const comparison = comparePlans(scanPlan, indexPlan);
      expect([...comparison.added].map(node => node.operation)).toEqual(['Index Scan']);
      expect([...comparison.removed].map(node => node.operation)).toEqual(['Seq Scan']);
      expect([...comparison.removed][0].object).toBe('film f');
      expect(comparison.cost).toEqual({ before: 100, after: 20 });
      expect(comparison.time).toBeUndefined();
   });

   it('counts repeated steps: one of two equal scans gone is one removed', () => {
      const twice: QueryPlan = { analyzed: false, root: step('Append', {}, [step('Seq Scan', { object: 't' }), step('Seq Scan', { object: 't' })]) };
      const once: QueryPlan = { analyzed: false, root: step('Append', {}, [step('Seq Scan', { object: 't' })]) };
      const comparison = comparePlans(twice, once);
      expect(comparison.added.size).toBe(0);
      expect(comparison.removed.size).toBe(1);
   });

   it('compares the times only when both plans were measured, the cost only when both have it', () => {
      const measured = (time: number): QueryPlan => ({ analyzed: true, executionTime: time, root: step('Seq Scan', { object: 'film', actualTime: time }) });
      expect(comparePlans(measured(40), measured(12)).time).toEqual({ before: 40, after: 12 });
      const noCost: QueryPlan = { analyzed: false, root: step('Full table scan', { object: 'film' }) };
      expect(comparePlans(noCost, noCost).cost).toBeUndefined();
   });

   it('compares a plan only with one measured the same way, on at least one same table', () => {
      expect(comparablePlans(scanPlan, indexPlan)).toBe(true);
      expect(comparablePlans(scanPlan, { ...indexPlan, analyzed: true })).toBe(false);
      const other: QueryPlan = { analyzed: false, root: step('Seq Scan', { object: 'payment' }) };
      expect(comparablePlans(scanPlan, other)).toBe(false);
      expect(comparablePlans(null, scanPlan)).toBe(false);
   });
});

describe('full scans and their tables', () => {
   const node = (operation: string, object?: string) => ({ operation, object, details: [] as never[], children: [] as never[] });

   it('recognizes the full scans of every engine', () => {
      for (const operation of ['Seq Scan', 'Parallel Seq Scan', 'Full table scan', 'Table scan on f', 'Table Scan', 'Clustered Index Scan'])
         expect(isFullScan(node(operation, 't')), operation).toBe(true);
      for (const operation of ['Index Scan', 'Full index scan', 'Index lookup', 'Hash Join', 'Clustered Index Seek'])
         expect(isFullScan(node(operation, 't')), operation).toBe(false);
      expect(isFullScan(node('Seq Scan'))).toBe(false);

      const scans = (plan: QueryPlan) => planNodes(plan.root).filter(isFullScan).map(step => step.object);
      expect(scans(planFromResult([{ name: 'QUERY PLAN' }], [[JSON.parse(fixture('pg.json'))]])).length).toBeGreaterThan(0);
      expect(scans(planFromResult([{ name: 'explain_key' }, { name: 'explain_value' }], [['physical_plan', fixture('duckdb.json')]])).length).toBeGreaterThan(0);
   });

   it('finds the table of a step from its name, its alias in the query, or the schema of the tab first', () => {
      const tables = [
         { schema: 'public', name: 'film' },
         { schema: 'public', name: 'language' },
         { schema: 'other', name: 'film' },
         { schema: 'other', name: 'payment' }
      ];
      expect(tableOfStep(node('Seq Scan', 'film f'), '', tables, 'public')).toEqual({ schema: 'public', name: 'film' });
      expect(tableOfStep(node('Seq Scan', 'film'), '', tables, 'other')).toEqual({ schema: 'other', name: 'film' });
      expect(tableOfStep(node('Seq Scan', 'payment'), '', tables, 'public')).toEqual({ schema: 'other', name: 'payment' });
      // Firebird and MySQL name the step after the alias
      expect(tableOfStep(node('Full table scan', 'L'), 'SELECT * FROM film f JOIN "language" AS l ON l.id = f.lid', tables, 'public')).toEqual({ schema: 'public', name: 'language' });
      expect(tableOfStep(node('Table scan on p'), 'select * from other.payment p', tables, 'public')).toBeNull();
      expect(tableOfStep(node('Seq Scan', 'p'), 'select * from other.payment p', tables, 'public')).toEqual({ schema: 'other', name: 'payment' });
      // In two schemas, none of them the tab's: which one is not known
      expect(tableOfStep(node('Seq Scan', 'film'), '', tables, 'third')).toBeNull();
      expect(tableOfStep(node('Seq Scan', 'missing'), '', tables, 'public')).toBeNull();
   });
});

describe('schemas of a query', () => {
   it('lists the schemas written before the tables', () => {
      expect([...schemasOfQuery('SELECT * FROM film f JOIN "Other".payment AS p ON true, x.y')]).toEqual(['other']);
      expect([...schemasOfQuery('UPDATE sales.orders SET a = 1')]).toEqual(['sales']);
   });
});

describe('plan for the agent from the query tab', () => {
   const aliasPlan: QueryPlan = { analyzed: false, root: { operation: 'Full table scan', object: 's', details: [{ label: 'Condition', value: '(`s`.`amount` > 1000)' }], children: [] } };

   it('an EXPLAIN written in the tab is checked on its statement: the plan names only the alias', () => {
      const policy = { excludedTables: ['salaries'], dataAccess: 'allowed' as const };
      expect(agentPlanOf(aliasPlan, 'EXPLAIN FORMAT=JSON SELECT * FROM salaries s WHERE s.amount > 1000', policy, ['payments'])).toBeNull();
      const plan = agentPlanOf(aliasPlan, 'EXPLAIN FORMAT=JSON SELECT * FROM payments s WHERE s.amount > 1000', policy, ['payments']);
      expect(plan.root.details).toEqual({ Condition: '(`s`.`amount` > ?)' });
   });

   it('a hidden table named with spaces is found, quoted or not', () => {
      const policy = { excludedTables: ['user secrets'], dataAccess: 'allowed' as const };
      const plan: QueryPlan = { analyzed: false, root: { operation: 'Seq Scan', object: 'user secrets', details: [], children: [] } };
      expect(agentPlanOf(plan, 'SELECT * FROM "user secrets"', policy, ['user secrets'])).toBeNull();
      expect(agentPlanOf(plan, null, policy, ['user secrets'])).toBeNull();
   });

   it('real rows only when the connection lets the agent see data', () => {
      const measured: QueryPlan = { analyzed: true, root: { operation: 'Seq Scan', object: 'payments', actualRows: 5, details: [], children: [] } };
      expect(agentPlanOf(measured, 'SELECT * FROM payments', { excludedTables: [] as string[], dataAccess: 'perTable' as const }, ['payments']).root.actualRows).toBeUndefined();
   });
});

describe('plan for the agent: attached databases', () => {
   it('a query on an attached database gives no plan to the agent', () => {
      const plan: QueryPlan = { analyzed: false, root: { operation: 'Seq Scan', object: 'users', details: [], children: [] } };
      const policy = { excludedTables: [] as string[], dataAccess: 'allowed' as const };
      expect(agentPlanOf(plan, 'SELECT * FROM pgprod.public.users', policy, ['users'], ['pgprod'])).toBeNull();
      expect(agentPlanOf(plan, 'SELECT * FROM users', policy, ['users'], ['pgprod'])).not.toBeNull();
   });
});
