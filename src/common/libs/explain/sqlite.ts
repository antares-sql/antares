import { PlanDetail, PlanNode, QueryPlan } from '../../interfaces/explain';

/**
 * EXPLAIN QUERY PLAN of SQLite: one row per step (id, parent, detail), the tree given by the parents. No rows, costs
 * or timings: only the steps, with the object, index and condition read from their text.
 */

/** A row as the driver gives it: an object, or an array in the order of the columns (id, parent, notused, detail) */
export type SQLitePlanRow = { id: number; parent: number; notused?: number; detail: string } | unknown[];

const SORTS: Record<string, string> = {
   'ORDER BY': 'Sort',
   'GROUP BY': 'Group',
   DISTINCT: 'Distinct'
};

/** The words of SQLite in sentence case: "LIST SUBQUERY 1" → "List subquery 1" */
const sentence = (text: string) => text.charAt(0) + text.slice(1).toLowerCase();

function step (detail: string): PlanNode {
   const details: PlanDetail[] = [];
   const node: PlanNode = { operation: sentence(detail), details, children: [] };

   // SCAN|SEARCH [TABLE] name [AS alias] [USING [COVERING] INDEX index | USING [INTEGER] PRIMARY KEY] [(condition)]
   const access = /^(SCAN|SEARCH) (?:TABLE |SUBQUERY )?(\S+)(?: AS (\S+))?(?: USING (COVERING )?(?:INDEX (\S+)|(INTEGER )?PRIMARY KEY|AUTOMATIC (?:COVERING |PARTIAL )*INDEX))?(?: \((.+)\))?/.exec(detail);
   const temp = /^USE TEMP B-TREE FOR (?:(?:LAST |RIGHT PART OF )?(ORDER BY|GROUP BY|DISTINCT)|(.+))$/.exec(detail);

   if (/^SCAN CONSTANT ROW$/.test(detail))
      node.operation = 'Constant row';
   else if (access) {
      const [, kind, object, alias, covering, index, integer, condition] = access;
      const primaryKey = !index && / PRIMARY KEY/.test(detail);
      node.object = alias ? `${object} ${alias}` : object;
      if (index) node.index = index;
      node.operation = kind === 'SCAN'
         ? index || covering ? 'Full index scan' : 'Full table scan'
         : primaryKey ? integer ? 'Rowid search' : 'Primary key search' : /AUTOMATIC/.test(detail) ? 'Automatic index search' : 'Index search';
      if (condition) details.push({ label: 'Condition', value: condition });
      if (covering) details.push({ label: 'Covering index', value: '✓' });
   }
   else if (temp)
      node.operation = temp[1] ? `${SORTS[temp[1]]} (temporary B-tree)` : `Temporary B-tree for ${temp[2].toLowerCase()}`;
   else {
      const named = /^(MATERIALIZE|CO-ROUTINE) (\S+)$/.exec(detail);
      if (named) {
         node.operation = sentence(named[1]);
         node.object = named[2];
      }
   }

   details.push({ label: 'Step', value: detail });
   return node;
}

export function parseSQLitePlan (rows: SQLitePlanRow[]): QueryPlan {
   const root: PlanNode = { operation: 'Query', details: [], children: [] };
   const byId = new Map<number, PlanNode>();

   for (const row of rows) {
      const [id, parent, detail] = Array.isArray(row)
         ? [Number(row[0]), Number(row[1]), String(row[3])]
         : [Number(row.id), Number(row.parent), String(row.detail)];
      const node = step(detail);
      byId.set(id, node);
      (byId.get(parent) ?? root).children.push(node);
   }

   return { root, analyzed: false };
}
