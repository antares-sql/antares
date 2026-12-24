/**
 * "Explain query" in the query tab: what is explained, an EXPLAIN written by hand recognized from its result, and the
 * steps that take most of the query.
 */
import { querySplitter } from 'common/libs/sqlScanner';
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { QueryPlan } from '../../../src/common/interfaces/explain';
import { costliestNodes, explainTarget, mentions, planFromResult, planNodes, selfMeasure, selfShare } from '../../../src/renderer/libs/explain';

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
