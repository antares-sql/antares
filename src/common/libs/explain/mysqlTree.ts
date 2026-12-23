import { PlanNode, QueryPlan } from '../../interfaces/explain';

/**
 * EXPLAIN ANALYZE of MySQL (8.0.18+): text in the TREE format, one step per line, four spaces per level:
 * `-> Index lookup on fc using PRIMARY (film_id=f.film_id)  (cost=0.25 rows=1) (actual time=0.001..0.002 rows=1 loops=186)`
 */

const STATS = /\s*\(cost=([\d.e+-]+)(?:\.\.([\d.e+-]+))? rows=([\d.e+-]+)\)/;
const ACTUAL = /\s*\(actual time=([\d.e+-]+)\.\.([\d.e+-]+) rows=([\d.e+-]+) loops=(\d+)\)/;
const NEVER = /\s*\(never executed\)/;

interface Line { depth: number; node: PlanNode }

function nodeOf (text: string): PlanNode {
   let rest = text;
   const node: PlanNode = { operation: '', details: [], children: [] };

   const stats = STATS.exec(rest);
   if (stats) {
      node.cost = Number(stats[2] ?? stats[1]);
      node.estimatedRows = Number(stats[3]);
      rest = rest.replace(stats[0], '');
   }
   const actual = ACTUAL.exec(rest);
   if (actual) {
      const loops = Number(actual[4]);
      // Per loop, as in PostgreSQL: the totals of all the loops
      node.actualTime = Number(actual[2]) * loops;
      node.actualRows = Number(actual[3]) * loops;
      node.loops = loops;
      rest = rest.replace(actual[0], '');
   }
   else if (NEVER.test(rest)) {
      node.actualRows = 0;
      node.actualTime = 0;
      node.loops = 0;
      rest = rest.replace(NEVER, '');
   }

   rest = rest.trim();
   // "Filter: (cond)", "Sort: rentals DESC": the part after the colon is a detail
   const colon = /^([^:(]+?):\s+(.+)$/.exec(rest);
   if (colon) {
      node.operation = colon[1];
      node.details.push({ label: colon[1], value: colon[2] });
   }
   else {
      // "Index lookup on fc using PRIMARY (film_id=f.film_id)": the condition is a detail (not in "Select #2 (subquery…)")
      const condition = /^(.*?\bon \S+.*?)\s+\((.+)\)$/.exec(rest);
      node.operation = condition ? condition[1] : rest;
      if (condition) node.details.push({ label: 'Condition', value: condition[2] });
   }

   const on = /\bon (\S+)(?: using (\S+))?/.exec(node.operation);
   if (on) {
      node.object = on[1];
      if (on[2]) node.index = on[2];
   }
   return node;
}

export function parseMySQLTreePlan (text: string): QueryPlan {
   const stack: Line[] = [];
   let root: PlanNode = null;

   for (const raw of text.split(/\r?\n/)) {
      const match = /^(\s*)-> (.*)$/.exec(raw);
      if (!match) {
         // A long condition continued on the next line
         if (raw.trim() && stack.length) stack[stack.length - 1].node.operation += ` ${raw.trim()}`;
         continue;
      }
      const depth = match[1].length / 4;
      const node = nodeOf(match[2]);
      while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
      if (stack.length) stack[stack.length - 1].node.children.push(node);
      else if (!root) root = node;
      stack.push({ depth, node });
   }

   if (!root) throw new Error('Not a plan in the TREE format');
   return { root, analyzed: root.loops !== undefined, executionTime: root.actualTime };
}
