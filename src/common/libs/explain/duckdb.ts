import { PlanDetail, PlanNode, QueryPlan } from '../../interfaces/explain';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * EXPLAIN (FORMAT JSON) and EXPLAIN ANALYZE (FORMAT JSON) of DuckDB. The estimated plan is a tree of operators with
 * their estimated rows and no cost; the analyzed one has the rows and the time of each operator by itself, in
 * seconds. DuckDB 2 names them `name`, `timing` and `intermediate_rows` under `operator`; 1.x `operator_type`,
 * `operator_timing` and `operator_cardinality` under `children`: both are read.
 */

/** Operators of DuckDB around the query, not steps of it */
const WRAPPERS = ['RESULT_COLLECTOR', 'EXPLAIN_ANALYZE', 'QUERY'];

/** "HASH_GROUP_BY" → "Hash Group By", as the operators of the other engines are written */
const words = (name: string) => name.toLowerCase().split('_').filter(Boolean).map(word => word === 'n' ? 'N' : word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

const num = (value: unknown) => (value === undefined || value === null || value === '' || Number.isNaN(Number(value)) ? undefined : Number(value));

function node (operator: any, analyzed: boolean): PlanNode {
   const name = String(operator.name ?? operator.operator_type ?? operator.operator_name ?? '').trim();
   const extra = operator.extra_info && typeof operator.extra_info === 'object' ? operator.extra_info : {};
   const details: PlanDetail[] = [];
   for (const [label, value] of Object.entries(extra)) {
      if (label === 'Estimated Cardinality' || value === '' || value === null || value === undefined) continue;
      details.push({ label, value: Array.isArray(value) ? value.join(', ') : typeof value === 'object' ? JSON.stringify(value) : String(value) });
   }

   const table = typeof extra.Table === 'string' ? extra.Table : undefined;
   const children = (operator.children ?? []).map((child: any) => node(child, analyzed));
   const own = analyzed ? num(operator.timing ?? operator.operator_timing) : undefined;

   return {
      operation: words(name),
      object: table ? table.split('.').pop() : undefined,
      estimatedRows: num(extra['Estimated Cardinality']),
      actualRows: analyzed ? num(operator.intermediate_rows ?? operator.operator_cardinality) : undefined,
      // DuckDB times each operator by itself: the tree wants it with its children, in milliseconds
      actualTime: own === undefined ? undefined : own * 1000 + children.reduce((sum: number, child: PlanNode) => sum + (child.actualTime ?? 0), 0),
      details,
      children
   };
}

/** Down the wrappers of DuckDB to the first operator of the query */
function firstStep (operators: any[]): any[] {
   if (operators.length === 1) {
      const name = String(operators[0].name ?? operators[0].operator_type ?? operators[0].operator_name ?? '').toUpperCase();
      if (WRAPPERS.includes(name)) return firstStep(operators[0].children ?? []);
   }
   return operators;
}

export function parseDuckDBPlan (json: string | object): QueryPlan {
   const value: any = typeof json === 'string' ? JSON.parse(json) : json;
   const analyzed = !Array.isArray(value);
   const operators = firstStep(Array.isArray(value) ? value : value.operator ?? value.children ?? []);
   const nodes = operators.map(operator => node(operator, analyzed));
   const root: PlanNode = nodes.length === 1
      ? nodes[0]
      : { operation: 'Query', details: [], children: nodes };

   const total = analyzed ? num(value.query?.total_time ?? value.latency ?? value.operator_timing) : undefined;
   const planning = analyzed
      ? ['parser', 'planner', 'optimizer', 'physical_planner'].reduce((sum: number | undefined, key) => {
         const time = num(value[key]?.total_time);
         return time === undefined ? sum : (sum ?? 0) + time;
      }, undefined)
      : undefined;

   return {
      root,
      analyzed,
      executionTime: total === undefined ? undefined : total * 1000,
      planningTime: planning === undefined ? undefined : planning * 1000
   };
}
