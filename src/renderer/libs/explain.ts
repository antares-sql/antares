import { AiConnectionPolicy } from 'common/interfaces/ai';
import { PlanNode, QueryPlan } from 'common/interfaces/explain';
import { isExcludedTableName } from 'common/libs/aiPolicy';
import { parseDuckDBPlan } from 'common/libs/explain/duckdb';
import { AgentPlan, planForAgent, sqlNames } from 'common/libs/explain/forAgent';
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

/** The table of a step, by its first word ("film f" → film), for comparing plans */
const objectName = (node: PlanNode) => node.object?.trim().split(/\s+/)[0]?.toLowerCase();

/** What identifies a step between two plans of the same query: what it does, on what, with which index */
const stepKey = (node: PlanNode) => [node.operation, objectName(node) ?? '', node.index ?? ''].join('\u0000');

/**
 * Two plans worth comparing: measured the same way (estimated or real timings) and on at least one same table.
 * The plan of another query would mark every step as changed.
 */
export function comparablePlans (before: QueryPlan | null, after: QueryPlan | null): boolean {
   if (!before || !after || before.analyzed !== after.analyzed) return false;
   const tables = new Set(planNodes(before.root).map(objectName).filter(Boolean));
   return planNodes(after.root).some(node => tables.has(objectName(node)));
}

export interface PlanComparison {
   /** Steps of the new plan the previous one didn't have */
   added: Set<PlanNode>;
   /** Steps of the previous plan the new one doesn't have */
   removed: Set<PlanNode>;
   /** Costs of the whole query, when both plans have them */
   cost?: { before: number; after: number };
   /** Milliseconds of the whole query, when both plans were measured */
   time?: { before: number; after: number };
}

/** Steps only in one of the two plans (equal steps counted: two scans of a table against one is one removed) */
function onlyIn (plan: QueryPlan, other: QueryPlan): Set<PlanNode> {
   const left = new Map<string, number>();
   for (const node of planNodes(other.root)) left.set(stepKey(node), (left.get(stepKey(node)) ?? 0) + 1);
   const only = new Set<PlanNode>();
   for (const node of planNodes(plan.root)) {
      const count = left.get(stepKey(node)) ?? 0;
      if (count) left.set(stepKey(node), count - 1);
      else only.add(node);
   }
   return only;
}

const totalTime = (plan: QueryPlan) => plan.executionTime ?? plan.root.actualTime;

export function comparePlans (before: QueryPlan, after: QueryPlan): PlanComparison {
   const comparison: PlanComparison = { added: onlyIn(after, before), removed: onlyIn(before, after) };
   if (before.root.cost !== undefined && after.root.cost !== undefined)
      comparison.cost = { before: before.root.cost, after: after.root.cost };
   if (before.analyzed && after.analyzed && totalTime(before) !== undefined && totalTime(after) !== undefined)
      comparison.time = { before: totalTime(before), after: totalTime(after) };
   return comparison;
}

/** A step reading the whole table, in the words each parser gives it */
export function isFullScan (node: PlanNode): boolean {
   return !!node.object && /^(?:Parallel )?Seq Scan\b|^Full table scan\b|^Table scan on\b|^Table Scan\b|^Clustered Index Scan\b/i.test(node.operation);
}

export interface PlanTable { schema: string; name: string }

const unquote = (name: string) => name.replace(/^[`"[]|[`"\]]$/g, '');
const NOT_ALIASES = new Set(['WHERE', 'ON', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'NATURAL', 'GROUP', 'ORDER', 'LIMIT', 'SET', 'USING', 'WITH', 'UNION', 'WINDOW', 'HAVING', 'VALUES', 'SELECT', 'OFFSET', 'FETCH', 'RETURNING']);

const PART = '(?:"[^"]+"|`[^`]+`|\\[[^\\]]+\\]|[\\w$]+)';

/** The tables a query reads or writes, with their alias: "FROM film f JOIN other.payment AS p" */
function tablesOfQuery (query: string): { schema?: string; name: string; alias?: string }[] {
   const re = new RegExp(`\\b(?:FROM|JOIN|UPDATE|INTO)\\s+(${PART}(?:\\.${PART})*)(?:\\s+(?:AS\\s+)?(${PART}))?`, 'gi');
   return [...(query ?? '').matchAll(re)].map(([, table, alias]) => {
      const parts = table.match(new RegExp(PART, 'g')).map(unquote);
      return {
         name: parts[parts.length - 1],
         schema: parts.length > 1 ? parts[parts.length - 2] : undefined,
         alias: alias && !NOT_ALIASES.has(alias.toUpperCase()) ? unquote(alias) : undefined
      };
   });
}

/** The tables of a query by their alias: f: film, p: other.payment */
function aliasesOf (query: string): Map<string, { schema?: string; name: string }> {
   return new Map(tablesOfQuery(query).filter(table => table.alias).map(({ alias, ...table }) => [alias.toLowerCase(), table]));
}

/** The schemas written in a query before its tables, lower case */
export const schemasOfQuery = (query: string) => new Set(tablesOfQuery(query).map(table => table.schema?.toLowerCase()).filter(Boolean));

/**
 * The table a step reads, among the tables of the connection: by the name in the step, else by its alias in the query
 * (Firebird and MySQL name steps after aliases). The schema of the tab first; null when not found or ambiguous.
 */
export function tableOfStep (node: PlanNode, query: string, tables: PlanTable[], schema: string): PlanTable | null {
   if (!node.object) return null;
   const aliases = aliasesOf(query);
   const words = node.object.trim().split(/\s+/).map(unquote);
   const wanted = [
      ...words.map(word => ({ name: word, schema: undefined as string })),
      ...words.map(word => aliases.get(word.toLowerCase())).filter(Boolean)
   ];

   for (const want of wanted) {
      const named = tables.filter(table => table.name.toLowerCase() === want.name.toLowerCase() && (!want.schema || table.schema.toLowerCase() === want.schema.toLowerCase()));
      const match = named.find(table => table.schema === schema) ?? (named.length === 1 ? named[0] : null);
      if (match) return match;
   }
   return null;
}

/**
 * The plan of the tab as the AI agent may see it, or null when it may read a table hidden from the agent: by the
 * statement that made it (an EXPLAIN written in the tab too: its plan may name only aliases) and by the plan itself.
 * `tables`: names of the tables of the connection known to the renderer.
 */
export function agentPlanOf (plan: QueryPlan, statement: string | null, policy: Pick<AiConnectionPolicy, 'excludedTables' | 'dataAccess'>, tables: string[], attached: string[] = []): AgentPlan | null {
   // Attached databases belong to other connections: the agent never sees them
   const attachedNames = new Set(attached.map(name => name.toLowerCase()));
   const hidden = (name: string) => isExcludedTableName(policy as AiConnectionPolicy, name) || attachedNames.has(name.toLowerCase());
   const names = sqlNames(statement ?? '');
   if (names.some(hidden)) return null;
   const knownNames = new Set([...names, ...tables.filter(table => !hidden(table))].map(name => name.toLowerCase()));
   return planForAgent(plan, { hidden, rows: policy.dataAccess === 'allowed', known: name => knownNames.has(name.toLowerCase()) });
}
