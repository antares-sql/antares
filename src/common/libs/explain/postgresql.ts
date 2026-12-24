import { PlanDetail, PlanNode, QueryPlan } from '../../interfaces/explain';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Facts of a node shown as details, in this order; the others (widths, buckets...) are left to the raw plan */
const DETAILS = [
   'Filter', 'Index Cond', 'Recheck Cond', 'Hash Cond', 'Merge Cond', 'Join Filter', 'Sort Key', 'Group Key',
   'Presorted Key', 'Sort Method', 'Rows Removed by Filter', 'Rows Removed by Join Filter', 'Rows Removed by Index Recheck',
   'Heap Fetches', 'Subplan Name', 'CTE Name', 'Function Name', 'Workers Planned', 'Workers Launched', 'Output'
];

const AGGREGATES: Record<string, string> = { Hashed: 'HashAggregate', Sorted: 'GroupAggregate', Mixed: 'MixedAggregate' };

/** The name the text EXPLAIN gives: "Hash Left Join", "HashAggregate", "Parallel Seq Scan", "Index Scan Backward" */
function operationOf (node: any): string {
   let name: string = node['Node Type'];
   if (name === 'Aggregate' && AGGREGATES[node.Strategy]) name = AGGREGATES[node.Strategy];
   if (node['Join Type'] && node['Join Type'] !== 'Inner' && /Join|Nested Loop/.test(name))
      name = name === 'Nested Loop' ? `Nested Loop ${node['Join Type']} Join` : name.replace(/Join$/, `${node['Join Type']} Join`);
   if (node['Parallel Aware']) name = `Parallel ${name}`;
   if (node['Scan Direction'] === 'Backward') name = `${name} Backward`;
   return name;
}

function objectOf (node: any): string | undefined {
   const relation = node['Relation Name'];
   if (relation) return node.Alias && node.Alias !== relation ? `${relation} ${node.Alias}` : relation;
   return node['CTE Name'] ?? node['Function Name'] ?? (node['Node Type'] === 'Subquery Scan' ? node.Alias : undefined);
}

function detailsOf (node: any): PlanDetail[] {
   return DETAILS
      .filter(key => node[key] !== undefined && node[key] !== null)
      .map(key => ({ label: key, value: Array.isArray(node[key]) ? node[key].join(', ') : String(node[key]) }));
}

function nodeOf (node: any, analyzed: boolean): PlanNode {
   const loops = node['Actual Loops'];
   const ran = analyzed && loops !== undefined;
   return {
      operation: operationOf(node),
      object: objectOf(node),
      index: node['Index Name'],
      estimatedRows: node['Plan Rows'],
      cost: node['Total Cost'],
      // Per loop in the plan: the totals of all the loops are what the step did
      ...(ran ? { actualRows: node['Actual Rows'] * loops, actualTime: node['Actual Total Time'] * loops, loops } : {}),
      details: detailsOf(node),
      children: (node.Plans ?? []).map((child: any) => nodeOf(child, analyzed))
   };
}

/** Plan of EXPLAIN (FORMAT JSON) or (ANALYZE, FORMAT JSON): the array the server returns, or its text */
export function parsePostgreSQLPlan (plan: unknown): QueryPlan {
   const [root] = (typeof plan === 'string' ? JSON.parse(plan) : plan) as any[];
   const analyzed = root['Execution Time'] !== undefined;
   return {
      root: nodeOf(root.Plan, analyzed),
      analyzed,
      executionTime: root['Execution Time'],
      planningTime: root['Planning Time']
   };
}
