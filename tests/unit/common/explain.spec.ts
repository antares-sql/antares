/**
 * Plans of every engine translated into one tree: operation, object, estimated rows, cost, details, children.
 * The fixtures are plans recorded from the sample databases (sakila, pagila) of the test servers.
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { PlanNode } from '../../../src/common/interfaces/explain';
import { parseMySQLJsonPlan } from '../../../src/common/libs/explain/mysql';
import { parseMySQLTreePlan } from '../../../src/common/libs/explain/mysqlTree';
import { parsePostgreSQLPlan } from '../../../src/common/libs/explain/postgresql';

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, '../../fixtures/explain', name), 'utf8');
const all = (node: PlanNode): PlanNode[] => [node, ...node.children.flatMap(all)];
const find = (node: PlanNode, predicate: (node: PlanNode) => boolean) => all(node).find(predicate);

describe('PostgreSQL plans', () => {
   it('estimated: operations named as the text EXPLAIN, objects with their alias, costs and rows', () => {
      const plan = parsePostgreSQLPlan(fixture('pg.json'));
      expect(plan.analyzed).toBe(false);
      expect(plan.root).toMatchObject({ operation: 'Limit', estimatedRows: 10 });
      expect(plan.root.cost).toBeGreaterThan(0);

      const scan = find(plan.root, node => node.object === 'film f');
      expect(scan).toBeDefined();
      expect(scan.details.find(({ label }) => label === 'Filter')?.value).toMatch(/rating/);
      expect(all(plan.root).some(node => /Left Join/.test(node.operation))).toBe(true);
      expect(all(plan.root).every(node => node.actualRows === undefined)).toBe(true);
   });

   it('analyzed: rows and times of all the loops, and the total time', () => {
      const plan = parsePostgreSQLPlan(JSON.parse(fixture('pg-analyze.json')));
      expect(plan.analyzed).toBe(true);
      expect(plan.executionTime).toBeGreaterThan(0);
      expect(plan.root.actualRows).toBe(10);

      const looped = find(plan.root, node => node.loops > 1);
      const raw = JSON.parse(fixture('pg-analyze.json'));
      const rawNodes: Record<string, unknown>[] = [];
      const walk = (n: Record<string, unknown>) => {
         rawNodes.push(n);
         ((n.Plans ?? []) as Record<string, unknown>[]).forEach(walk);
      };
      walk(raw[0].Plan);
      if (looped) {
         const source = rawNodes.find(n => n['Actual Loops'] === looped.loops && n['Node Type'] && looped.operation.includes(n['Node Type'] as string));
         expect(looped.actualRows).toBe((source['Actual Rows'] as number) * looped.loops);
      }
   });
});

describe('MySQL plans', () => {
   it('estimated (JSON): tables with access, index and cost, the subquery of the condition under its table', () => {
      const plan = parseMySQLJsonPlan(fixture('mysql.json'));
      expect(plan.analyzed).toBe(false);
      expect(plan.root.operation).toBe('Sort');
      expect(plan.root.cost).toBeCloseTo(673.6);

      const film = find(plan.root, node => node.object === 'f');
      expect(film).toMatchObject({ operation: 'Full table scan', estimatedRows: 1000 });
      expect(film.details).toContainEqual({ label: 'Access type', value: 'ALL' });
      expect(film.children[0]).toMatchObject({ operation: 'Query block #2' });
      expect(find(plan.root, node => node.object === 'fc')).toMatchObject({ operation: 'Index lookup', index: 'PRIMARY' });
   });

   it('analyzed (TREE text): steps by indentation, real rows and times of all the loops', () => {
      const plan = parseMySQLTreePlan(fixture('mysql-analyze.tree'));
      expect(plan.analyzed).toBe(true);
      expect(plan.root).toMatchObject({ operation: 'Limit', actualRows: 10, loops: 1 });

      const lookup = find(plan.root, node => node.object === 'fc');
      expect(lookup).toMatchObject({ index: 'PRIMARY', loops: 186, actualRows: 186, estimatedRows: 1 });
      expect(lookup.operation).toBe('Covering index lookup on fc using PRIMARY');
      expect(lookup.details).toContainEqual({ label: 'Condition', value: 'film_id=f.film_id' });

      const filter = find(plan.root, node => node.operation === 'Filter');
      expect(filter.details[0].value).toMatch(/rating in/);
      expect(filter.children.map(child => child.operation)).toEqual(['Table scan on f', 'Select #2 (subquery in condition; run only once)']);
   });
});

describe('MariaDB plans', () => {
   it('estimated: filesort over a temporary table, tables with cost and rows per loop', () => {
      const plan = parseMySQLJsonPlan(fixture('maria.json'));
      expect(plan.analyzed).toBe(false);
      expect(plan.root.cost).toBeGreaterThan(0);
      expect(plan.root.operation).toBe('Sort');
      const rental = find(plan.root, node => node.object === 'r');
      expect(rental).toMatchObject({ operation: 'Index lookup', index: 'idx_fk_inventory_id' });
      expect(find(plan.root, node => node.operation === 'Query block #2')).toBeDefined();
   });

   it('analyzed: real rows of all the loops, times of the tables', () => {
      const plan = parseMySQLJsonPlan(JSON.parse(fixture('maria-analyze.json')));
      expect(plan.analyzed).toBe(true);
      expect(plan.executionTime).toBeGreaterThan(0);
      const fc = find(plan.root, node => node.object === 'fc');
      expect(fc.loops).toBe(16);
      expect(fc.actualRows).toBeCloseTo(1000);
      expect(fc.actualTime).toBeGreaterThan(0);
   });
});
