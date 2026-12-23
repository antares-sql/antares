import { PlanDetail, PlanNode, QueryPlan } from '../../interfaces/explain';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * EXPLAIN FORMAT=JSON of MySQL and EXPLAIN/ANALYZE FORMAT=JSON of MariaDB. Same skeleton (query blocks, nested loops,
 * tables, wrappers for sorting and grouping), different fields for rows, costs and times: both are read here.
 */

/** The access types in words: the engine's code stays in the details */
const ACCESS: Record<string, string> = {
   ALL: 'Full table scan',
   index: 'Full index scan',
   range: 'Index range scan',
   ref: 'Index lookup',
   eq_ref: 'Unique index lookup',
   ref_or_null: 'Index lookup or null',
   const: 'Single row',
   system: 'Single row',
   fulltext: 'Full-text search',
   index_merge: 'Index merge',
   unique_subquery: 'Unique subquery lookup',
   index_subquery: 'Subquery index lookup',
   hash: 'Hash join'
};

/** Steps wrapping others, with their name */
const WRAPPERS: Record<string, string> = {
   ordering_operation: 'Sort',
   grouping_operation: 'Group',
   duplicates_removal: 'Distinct',
   windowing: 'Window',
   filesort: 'Sort',
   temporary_table: 'Temporary table',
   read_sorted_file: 'Read sorted file',
   having_condition: 'Having',
   materialized: 'Materialize'
};

const SUBQUERIES = ['attached_subqueries', 'subqueries', 'optimized_away_subqueries', 'select_list_subqueries', 'order_by_subqueries', 'group_by_subqueries', 'having_subqueries'];

const num = (value: unknown) => (value === undefined || value === null || value === '' ? undefined : Number(value));
const sum = (values: (number | undefined)[]) => {
   const known = values.filter(value => value !== undefined && !Number.isNaN(value));
   return known.length ? known.reduce((a, b) => a + b, 0) : undefined;
};

function detail (details: PlanDetail[], label: string, value: unknown) {
   if (value === undefined || value === null || value === false) return;
   details.push({ label, value: Array.isArray(value) ? value.join(', ') : value === true ? '✓' : String(value) });
}

/** A node whose cost and time are the ones of its children, when the engine gives none of its own */
function synthetic (operation: string, children: PlanNode[], details: PlanDetail[] = [], own: Partial<PlanNode> = {}): PlanNode {
   return {
      operation,
      cost: own.cost ?? sum(children.map(child => child.cost)),
      estimatedRows: own.estimatedRows,
      actualRows: own.actualRows,
      actualTime: own.actualTime ?? (children.some(child => child.actualTime !== undefined) ? sum(children.map(child => child.actualTime)) : undefined),
      loops: own.loops,
      details,
      children
   };
}

function tableNode (table: any): PlanNode {
   const details: PlanDetail[] = [];
   detail(details, 'Access type', table.access_type);
   detail(details, 'Filter', table.attached_condition);
   detail(details, 'Index condition', table.index_condition);
   detail(details, 'Ref', table.ref);
   detail(details, 'Used key parts', table.used_key_parts);
   detail(details, 'Possible keys', table.possible_keys);
   detail(details, 'Covering index', table.using_index);
   detail(details, 'Filtered %', table.filtered);
   detail(details, 'Real filtered %', table.r_filtered);
   detail(details, 'Join buffer', table.using_join_buffer ?? table.block_nl_join?.join_type);
   detail(details, 'Message', table.message);

   // MySQL: per scan and cost parts; MariaDB: rows and cost per loop, real values per loop
   const loops = num(table.r_loops);
   const rowsPerLoop = num(table.r_rows);
   const cost = table.cost_info ? sum([num(table.cost_info.read_cost), num(table.cost_info.eval_cost)]) : num(table.cost);
   const time = sum([num(table.r_table_time_ms), num(table.r_other_time_ms)]);

   const children = [
      ...(table.materialized_from_subquery?.query_block ? [blockNode(table.materialized_from_subquery.query_block)] : []),
      ...subqueryNodes(table)
   ];

   return {
      operation: ACCESS[table.access_type] ?? table.access_type ?? 'Table',
      object: table.table_name,
      index: table.key,
      estimatedRows: num(table.rows_examined_per_scan ?? table.rows),
      cost: children.length ? sum([cost, ...children.map(child => child.cost)]) : cost,
      // MariaDB: r_rows are read, r_filtered of them pass the condition
      ...(loops !== undefined ? { actualRows: rowsPerLoop !== undefined ? Math.round(rowsPerLoop * loops * (num(table.r_filtered) ?? 100)) / 100 : undefined, actualTime: time, loops } : {}),
      details,
      children
   };
}

function subqueryNodes (node: any): PlanNode[] {
   return SUBQUERIES.flatMap(key => (node[key] ?? []).map((sub: any) => blockNode(sub.query_block ?? sub)));
}

/** The content of a block or of a wrapper: tables, nested loops, wrappers, unions */
function contentNodes (node: any): PlanNode[] {
   const nodes: PlanNode[] = [];
   if (node.table) nodes.push(tableNode(node.table));
   if (node.nested_loop) {
      const tables = node.nested_loop.flatMap((item: any) => contentNodes(item));
      nodes.push(tables.length === 1 ? tables[0] : synthetic('Nested loop', tables));
   }
   for (const [key, name] of Object.entries(WRAPPERS)) {
      if (!node[key] || typeof node[key] !== 'object') continue;
      const wrapper = node[key];
      const details: PlanDetail[] = [];
      detail(details, 'Sort key', wrapper.sort_key);
      detail(details, 'Filesort', wrapper.using_filesort);
      detail(details, 'Temporary table', wrapper.using_temporary_table);
      detail(details, 'Limit', wrapper.r_limit);
      detail(details, 'Condition', typeof wrapper === 'object' ? wrapper.attached_condition ?? wrapper.condition : undefined);
      const loops = num(wrapper.r_loops);
      nodes.push(synthetic(name, [...contentNodes(wrapper), ...subqueryNodes(wrapper)], details, {
         actualRows: num(wrapper.r_output_rows),
         actualTime: num(wrapper.r_total_time_ms),
         loops
      }));
   }
   const union = node.union_result;
   if (union) {
      const specs = union.query_specifications ?? union.query_blocks ?? [];
      nodes.push(synthetic('Union', specs.map((spec: any) => blockNode(spec.query_block ?? spec))));
   }
   return nodes;
}

function blockNode (block: any): PlanNode {
   const children = [...contentNodes(block), ...subqueryNodes(block)];
   const details: PlanDetail[] = [];
   detail(details, 'Message', block.message ?? block.table?.message);
   return synthetic(`Query block #${block.select_id ?? 1}`, children, details, {
      cost: num(block.cost_info?.query_cost ?? block.cost),
      actualTime: num(block.r_total_time_ms),
      loops: num(block.r_loops)
   });
}

/** Plan of EXPLAIN FORMAT=JSON (MySQL, MariaDB) or ANALYZE FORMAT=JSON (MariaDB): the object or its text */
export function parseMySQLJsonPlan (plan: unknown): QueryPlan {
   const json = (typeof plan === 'string' ? JSON.parse(plan) : plan) as any;
   const root = blockNode(json.query_block);
   const analyzed = json.query_block?.r_loops !== undefined;
   return {
      root: root.children.length === 1 && !root.details.length ? { ...root.children[0], cost: root.cost ?? root.children[0].cost } : root,
      analyzed,
      executionTime: analyzed ? num(json.query_block.r_total_time_ms) : undefined,
      planningTime: num(json.query_optimization?.r_total_time_ms)
   };
}
