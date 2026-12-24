/**
 * Plans of every engine translated into one tree: operation, object, estimated rows, cost, details, children.
 * The fixtures are plans recorded from the sample databases (sakila, pagila) of the test servers.
 */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { PlanNode } from '../../../src/common/interfaces/explain';
import { parseDuckDBPlan } from '../../../src/common/libs/explain/duckdb';
import { parseFirebirdPlan } from '../../../src/common/libs/explain/firebird';
import { parseMySQLJsonPlan } from '../../../src/common/libs/explain/mysql';
import { parseMySQLTreePlan } from '../../../src/common/libs/explain/mysqlTree';
import { parsePostgreSQLPlan } from '../../../src/common/libs/explain/postgresql';
import { parseSQLitePlan } from '../../../src/common/libs/explain/sqlite';
import { parseSQLServerPlan } from '../../../src/common/libs/explain/sqlserver';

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

describe('SQLite plans', () => {
   // EXPLAIN QUERY PLAN of SQLite 3.54 on chinook
   const union = [
      { id: 2, parent: 0, notused: 0, detail: 'MERGE (UNION)' },
      { id: 4, parent: 2, notused: 0, detail: 'LEFT' },
      { id: 8, parent: 4, notused: 106, detail: 'SEARCH tracks USING INDEX IFK_TrackAlbumId (AlbumId=?)' },
      { id: 12, parent: 4, notused: 0, detail: 'LIST SUBQUERY 1' },
      { id: 14, parent: 12, notused: 99, detail: 'SCAN albums' },
      { id: 44, parent: 4, notused: 0, detail: 'USE TEMP B-TREE FOR ORDER BY' },
      { id: 61, parent: 2, notused: 0, detail: 'RIGHT' },
      { id: 64, parent: 61, notused: 113, detail: 'SEARCH tracks USING INTEGER PRIMARY KEY (rowid<?)' }
   ];

   it('a tree by the parent of each step, under one root', () => {
      const plan = parseSQLitePlan(union);
      expect(plan.analyzed).toBe(false);
      expect(plan.root.children).toHaveLength(1);
      const merge = plan.root.children[0];
      expect(merge.operation).toBe('Merge (union)');
      expect(merge.children.map(child => child.operation)).toEqual(['Left', 'Right']);
      expect(merge.children[0].children.map(child => child.operation)).toEqual(['Index search', 'List subquery 1', 'Sort (temporary B-tree)']);
      expect(find(plan.root, node => node.object === 'albums')?.operation).toBe('Full table scan');
      expect(all(plan.root).every(node => node.cost === undefined && node.estimatedRows === undefined)).toBe(true);
   });

   it('object, index and condition of scans and searches, the text of SQLite kept', () => {
      const plan = parseSQLitePlan([
         { id: 7, parent: 0, notused: 96, detail: 'SCAN a' },
         { id: 9, parent: 0, notused: 35, detail: 'SEARCH b USING COVERING INDEX IFK_AlbumArtistId (ArtistId=?)' },
         { id: 10, parent: 0, notused: 0, detail: 'SCAN tracks USING COVERING INDEX IFK_TrackAlbumId' },
         { id: 11, parent: 0, notused: 0, detail: 'SEARCH tracks USING INTEGER PRIMARY KEY (rowid=?)' },
         { id: 13, parent: 0, notused: 0, detail: 'USE TEMP B-TREE FOR GROUP BY' }
      ]);
      const [scan, search, indexScan, rowid, group] = plan.root.children;
      expect(scan).toMatchObject({ operation: 'Full table scan', object: 'a' });
      expect(search).toMatchObject({ operation: 'Index search', object: 'b', index: 'IFK_AlbumArtistId' });
      expect(search.details).toEqual(expect.arrayContaining([
         { label: 'Condition', value: 'ArtistId=?' },
         { label: 'Covering index', value: '✓' },
         { label: 'Step', value: 'SEARCH b USING COVERING INDEX IFK_AlbumArtistId (ArtistId=?)' }
      ]));
      expect(indexScan).toMatchObject({ operation: 'Full index scan', object: 'tracks', index: 'IFK_TrackAlbumId' });
      expect(rowid).toMatchObject({ operation: 'Rowid search', object: 'tracks' });
      expect(group.operation).toBe('Group (temporary B-tree)');
   });

   it('the words of older versions (SCAN TABLE), and rows as arrays', () => {
      const plan = parseSQLitePlan([[3, 0, 0, 'SCAN TABLE film AS f'], [5, 0, 0, 'SEARCH TABLE actor USING PRIMARY KEY (actor_id=?)']]);
      expect(plan.root.children[0]).toMatchObject({ operation: 'Full table scan', object: 'film f' });
      expect(plan.root.children[1]).toMatchObject({ operation: 'Primary key search', object: 'actor' });
   });
});

describe('DuckDB plans', () => {
   it('estimated: operators named in words, the table, its filters and the estimated rows, no cost', () => {
      const plan = parseDuckDBPlan(fixture('duckdb.json'));
      expect(plan.analyzed).toBe(false);
      expect(plan.root.operation).toBe('Top N');
      const scan = find(plan.root, node => node.object === 'film');
      expect(scan).toMatchObject({ operation: 'Seq Scan', estimatedRows: 200 });
      expect(scan.details).toEqual(expect.arrayContaining([{ label: 'Filters', value: '(id > 10)' }, { label: 'Table', value: 'memory.main.film' }]));
      expect(find(plan.root, node => node.operation === 'Hash Join').details).toEqual(expect.arrayContaining([{ label: 'Join Type', value: 'INNER' }]));
      expect(all(plan.root).every(node => node.cost === undefined && node.actualTime === undefined)).toBe(true);
   });

   it('with the real timings: rows of each step, the time of a step with its children, the wrappers of DuckDB left out', () => {
      const plan = parseDuckDBPlan(fixture('duckdb-analyze.json'));
      expect(plan.analyzed).toBe(true);
      expect(plan.root).toMatchObject({ operation: 'Top N', actualRows: 3 });
      expect(plan.executionTime).toBeGreaterThan(0);
      for (const node of all(plan.root)) {
         expect(node.actualTime).toBeGreaterThanOrEqual(0);
         for (const child of node.children) expect(node.actualTime).toBeGreaterThanOrEqual(child.actualTime);
      }
      expect(find(plan.root, node => node.object === 'film').actualRows).toBe(989);
   });

   it('the analyzed plan of DuckDB 1.x (operator_type, operator_timing, latency)', () => {
      const plan = parseDuckDBPlan(JSON.stringify({
         latency: 0.01,
         children: [{
            operator_type: 'PROJECTION',
            operator_timing: 0.001,
            operator_cardinality: 2,
            extra_info: {},
            children: [{ operator_type: 'TABLE_SCAN', operator_timing: 0.004, operator_cardinality: 2, extra_info: { Table: 'film' }, children: [] }]
         }]
      }));
      expect(plan).toMatchObject({ analyzed: true, executionTime: 10 });
      expect(plan.root).toMatchObject({ operation: 'Projection', actualRows: 2, actualTime: 5 });
      expect(plan.root.children[0]).toMatchObject({ operation: 'Table Scan', object: 'film', actualTime: 4 });
   });
});

describe('SQL Server plans', () => {
   it('estimated: physical operators with the logical one when it says more, objects with their alias, costs', () => {
      const plan = parseSQLServerPlan(fixture('sqlserver.xml'));
      expect(plan.analyzed).toBe(false);
      expect(plan.root).toMatchObject({ operation: 'Sort', estimatedRows: 1 });
      expect(plan.root.cost).toBeCloseTo(0.0584515);
      expect(all(plan.root).map(node => node.operation)).toEqual(expect.arrayContaining(['Nested Loops (Inner Join)', 'Hash Match (Aggregate)', 'Stream Aggregate']));
      const seek = find(plan.root, node => node.object === 'it_film f');
      expect(seek).toMatchObject({ operation: 'Clustered Index Seek', estimatedRows: 990 });
      expect(seek.index).toMatch(/^PK__it_film__/);
      expect(seek.details.find(({ label }) => label === 'Seek')?.value).toBe('f.id > (10)');
      expect(all(plan.root).every(node => node.actualRows === undefined)).toBe(true);
   });

   it('with the real timings: rows and executions of all the threads, the elapsed time', () => {
      const plan = parseSQLServerPlan(fixture('sqlserver-analyze.xml'));
      expect(plan.analyzed).toBe(true);
      expect(plan.root.actualRows).toBe(1);
      expect(find(plan.root, node => node.object === 'it_film f')).toMatchObject({ actualRows: 990, loops: 1 });
      expect(find(plan.root, node => node.object === 'it_cat c').loops).toBeGreaterThanOrEqual(1);
      // Steps measured by SQL Server have their time (Compute Scalar can have no counters)
      expect(all(plan.root).filter(node => node.actualRows !== undefined).every(node => node.actualTime !== undefined)).toBe(true);
      expect(plan.root.actualTime).toBeDefined();
      expect(plan.executionTime).toBeGreaterThanOrEqual(0);
   });

   it('reads the escaped text of the attributes', () => {
      const plan = parseSQLServerPlan('<ShowPlanXML><BatchSequence><Batch><Statements><StmtSimple><QueryPlan><RelOp PhysicalOp="Filter" LogicalOp="Filter" EstimateRows="2" EstimatedTotalSubtreeCost="1"><Filter><Predicate><ScalarOperator ScalarString="[t].[n]&gt;(15) AND [t].[s]=N&apos;a&amp;b&apos;" /></Predicate></Filter></RelOp></QueryPlan></StmtSimple></Statements></Batch></BatchSequence></ShowPlanXML>');
      expect(plan.root.details).toEqual([{ label: 'Predicate', value: '[t].[n]>(15) AND [t].[s]=N\'a&b\'' }]);
   });
});

describe('Firebird plans', () => {
   it('reads joins, sorts and the accesses of a plan', () => {
      const plan = parseFirebirdPlan('\nPLAN SORT (SORT (HASH (C NATURAL, F INDEX (RDB$PRIMARY507))))');
      expect(plan.analyzed).toBe(false);
      const [sort] = plan.root.children;
      expect(sort.operation).toBe('Sort');
      const hash = sort.children[0].children[0];
      expect(hash.operation).toBe('Hash join');
      expect(hash.children.map(n => [n.operation, n.object, n.index])).toEqual([
         ['Full table scan', 'C', undefined],
         ['Index lookup', 'F', 'RDB$PRIMARY507']
      ]);
   });

   it('reads a single access, an index order and several indexes', () => {
      expect(parseFirebirdPlan('PLAN (IT_PFILM NATURAL)').root.children[0]).toMatchObject({ operation: 'Full table scan', object: 'IT_PFILM' });
      expect(parseFirebirdPlan('PLAN (IT_PFILM ORDER RDB$PRIMARY507)').root.children[0]).toMatchObject({ operation: 'Index order scan', object: 'IT_PFILM', index: 'RDB$PRIMARY507' });
      const order = parseFirebirdPlan('PLAN (T ORDER IDX_A INDEX (IDX_B, IDX_C))').root.children[0];
      expect(order).toMatchObject({ operation: 'Index order scan', index: 'IDX_A' });
      expect(order.details).toContainEqual({ label: 'Filter indexes', value: 'IDX_B, IDX_C' });
      expect(parseFirebirdPlan('PLAN (T INDEX (IDX_B, IDX_C))').root.children[0].index).toBe('IDX_B, IDX_C');
   });

   it('keeps one branch per PLAN line, views and quoted names', () => {
      const text = 'PLAN (IT_PCAT INDEX (RDB$PRIMARY506))\nPLAN JOIN (V T NATURAL, "my table" INDEX ("my index"), MERGE (SORT (A NATURAL), SORT (B NATURAL)))';
      const plan = parseFirebirdPlan(`\n${text}`);
      expect(plan.root.children).toHaveLength(2);
      const join = plan.root.children[1];
      expect(join.operation).toBe('Nested loop join');
      expect(join.children[0].object).toBe('V T');
      expect(join.children[1]).toMatchObject({ object: 'my table', index: 'my index' });
      expect(join.children[2].operation).toBe('Merge join');
      expect(plan.root.details).toContainEqual({ label: 'Plan', value: text });
   });

   it('keeps the text of a plan it cannot read', () => {
      const plan = parseFirebirdPlan('PLAN SOMETHING NEW (');
      expect(plan.root.children[0].operation).toBe('PLAN SOMETHING NEW (');
   });
});

describe('SQLite constant rows', () => {
   it('a constant row is no scan of a table', () => {
      const plan = parseSQLitePlan([{ id: 2, parent: 0, detail: 'SCAN CONSTANT ROW' }]);
      expect(plan.root.children[0]).toMatchObject({ operation: 'Constant row' });
      expect(plan.root.children[0].object).toBeUndefined();
   });
});
