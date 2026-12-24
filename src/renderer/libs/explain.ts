import { PlanNode, QueryPlan } from 'common/interfaces/explain';
import { parseDuckDBPlan } from 'common/libs/explain/duckdb';
import { parseMySQLJsonPlan } from 'common/libs/explain/mysql';
import { parseMySQLTreePlan } from 'common/libs/explain/mysqlTree';
import { parsePostgreSQLPlan } from 'common/libs/explain/postgresql';
import { parseSQLitePlan, SQLitePlanRow } from 'common/libs/explain/sqlite';
import { parseSQLServerPlan } from 'common/libs/explain/sqlserver';

/** What "Explain query" explains: the selection, else the query at the cursor; one statement only */
export function explainTarget (selection: string, atCursor: string, split: (sql: string) => string[]): { query: string } | { problem: 'several' | 'none' } {
   const source = selection.trim() ? selection : atCursor;
   const statements = split(source).map(statement => statement.trim().replace(/;\s*$/, '')).filter(Boolean);
   if (!statements.length) return { problem: 'none' };
   if (statements.length > 1) return { problem: 'several' };
   return { query: statements[0] };
}

/**
 * The plan of an EXPLAIN written by hand, recognized by its result: one column, one row (PostgreSQL JSON, MySQL and
 * MariaDB JSON, the TREE text of MySQL), the JSON of DuckDB, the Showplan XML of SQL Server, or the steps of EXPLAIN QUERY PLAN of SQLite. Null for any other result: the
 * grid shows it as it is.
 */
export function planFromResult (fields: { name: string; alias?: string }[], rows: unknown[]): QueryPlan | null {
   const names = (fields ?? []).map(field => (field.name || field.alias || '').toLowerCase());
   if (names.join() === 'id,parent,notused,detail' && rows?.length) return parseSQLitePlan(rows as SQLitePlanRow[]);
   if (names.join() === 'explain_key,explain_value' && rows?.length === 1) {
      const value = Array.isArray(rows[0]) ? rows[0][1] : (rows[0] as Record<string, unknown>)?.explain_value;
      if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return null; // The boxes of the default format: as they are
      try {
         return parseDuckDBPlan(value);
      }
      catch {
         return null;
      }
   }
   if (fields?.length !== 1 || rows?.length !== 1) return null;
   const row = rows[0];
   const value = Array.isArray(row) ? row[0] : row && typeof row === 'object' ? Object.values(row)[0] : null;
   // mysql2 leaves the name of a computed column empty and gives it as the alias
   const name = (fields[0].name || fields[0].alias || '').toUpperCase();

   try {
      if (name === 'QUERY PLAN') {
         const plan = typeof value === 'string' ? JSON.parse(value) : value;
         return Array.isArray(plan) && plan[0]?.Plan ? parsePostgreSQLPlan(plan) : null;
      }
      if (/XML SHOWPLAN$/.test(name) && typeof value === 'string') return parseSQLServerPlan(value);
      if ((name === 'EXPLAIN' || name === 'ANALYZE') && typeof value === 'string') {
         const text = value.trim();
         if (text.startsWith('{') && text.includes('"query_block"')) return parseMySQLJsonPlan(text);
         if (text.startsWith('->')) return parseMySQLTreePlan(text);
      }
   }
   catch {
      return null;
   }
   return null;
}

/** What a node measures: the real time when the query ran, else the cost */
const measure = (plan: QueryPlan, node: PlanNode) => (plan.analyzed ? node.actualTime : node.cost);

/** What the step itself takes, its children excluded (the engines give the totals) */
export function selfMeasure (plan: QueryPlan, node: PlanNode): number | undefined {
   const total = measure(plan, node);
   if (total === undefined) return undefined;
   const children = node.children.reduce((sum, child) => sum + (measure(plan, child) ?? 0), 0);
   return Math.max(0, total - children);
}

/** Every node, depth first, in the order of the tree */
export const planNodes = (node: PlanNode): PlanNode[] => [node, ...node.children.flatMap(planNodes)];

/**
 * The steps that take most of the query: at most `max`, each with at least `minShare` of the total, the costliest
 * first. Empty when the engine gives no cost.
 */
export function costliestNodes (plan: QueryPlan, max = 3, minShare = 0.1): PlanNode[] {
   const nodes = planNodes(plan.root).map(node => ({ node, self: selfMeasure(plan, node) ?? 0 }));
   const total = nodes.reduce((sum, { self }) => sum + self, 0);
   if (!total) return [];
   return nodes
      .filter(({ self }) => self / total >= minShare)
      .sort((a, b) => b.self - a.self)
      .slice(0, max)
      .map(({ node }) => node);
}

/** Share of the whole query a node takes by itself, 0–1 */
export function selfShare (plan: QueryPlan, node: PlanNode): number {
   const total = planNodes(plan.root).reduce((sum, item) => sum + (selfMeasure(plan, item) ?? 0), 0);
   return total ? (selfMeasure(plan, node) ?? 0) / total : 0;
}

/** Whether the operation already names the object or index (as "Seq Scan on film" does): only whole words count */
export function mentions (operation: string, name: string): boolean {
   return operation.split(/\s+/).includes(name);
}
