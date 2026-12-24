import { PlanNode, QueryPlan } from '../../interfaces/explain';

/**
 * The plan of a query as the AI agent gets it, from its own explain_query tool or from "Ask the agent" on a plan.
 * Conditions keep their shape but lose their values: they can be values of the rows (MySQL puts those of the tables
 * read first into the conditions) or of the query. A plan that reads a table hidden from the agent is not given.
 */

/** Steps given at most: enough for any plan worth reading, a bound on what reaches the agent */
export const AGENT_PLAN_MAX_STEPS = 300;

export interface AgentPlanStep {
   operation: string;
   object?: string;
   index?: string;
   estimatedRows?: number;
   cost?: number;
   actualRows?: number;
   timeMs?: number;
   loops?: number;
   details?: Record<string, string>;
   children?: AgentPlanStep[];
}

export interface AgentPlan {
   /** Real timings (the query ran) or the estimates of the planner */
   analyzed: boolean;
   executionTimeMs?: number;
   root: AgentPlanStep;
   /** More steps than AGENT_PLAN_MAX_STEPS: the rest is left out */
   truncated?: boolean;
}

export interface AgentPlanOptions {
   /** Whether a name (table, alias, index, word of a condition) is of a table hidden from the agent */
   hidden: (name: string) => boolean;
   /** Real rows of the steps: counts of the data, only when the agent may see data */
   rows: boolean;
}

/*
 * Quoted names first, kept as they are: "col 1", `col`, [col]. Then the values: strings with their prefix (N'', E'',
 * X'', B''), hex, numbers with their sign. Names with digits (t1, RDB$PRIMARY5) and parameters ($1) stay.
 */
const TOKENS = /("(?:[^"]|"")*"|`[^`]*`|\[[A-Za-z_@#][^\]]*\])|(?:\b(?:U&|[NEXB]))?'(?:[^'\\]|''|\\.)*'|\b0x[0-9a-f]+\b|(?<![\w$.])(?:-(?=\d))?\d+(?:\.\d+)?(?:e[+-]?\d+)?(?![\w$])/gi;

/** A condition with its values replaced by ? */
export const withoutValues = (text: string) => text.replace(TOKENS, (match, name) => name ?? '?');

/** Every name a text may mention: words, and quoted names without their quotes */
const namesIn = (text: string) => (text.match(/"(?:[^"]|"")+"|`[^`]+`|\[[^\]]+\]|[\w$#@]+/g) ?? [])
   .map(name => name.replace(/^["`[]|["`\]]$/g, ''));

function readsHidden (node: PlanNode, hidden: (name: string) => boolean): boolean {
   const texts = [node.operation, node.object ?? '', node.index ?? '', ...node.details.map(detail => detail.value)];
   return texts.some(text => namesIn(text).some(hidden)) || node.children.some(child => readsHidden(child, hidden));
}

export function planForAgent (plan: QueryPlan, { hidden, rows }: AgentPlanOptions): AgentPlan | null {
   if (readsHidden(plan.root, hidden)) return null;
   let left = AGENT_PLAN_MAX_STEPS;
   let truncated = false;

   const convert = (node: PlanNode): AgentPlanStep => {
      left--;
      const step: AgentPlanStep = { operation: withoutValues(node.operation) };
      if (node.object) step.object = node.object;
      if (node.index) step.index = node.index;
      if (node.estimatedRows !== undefined) step.estimatedRows = node.estimatedRows;
      if (node.cost !== undefined) step.cost = node.cost;
      if (rows && node.actualRows !== undefined) step.actualRows = node.actualRows;
      if (node.actualTime !== undefined) step.timeMs = node.actualTime;
      if (node.loops !== undefined) step.loops = node.loops;
      if (node.details.length) step.details = Object.fromEntries(node.details.map(detail => [detail.label, withoutValues(detail.value)]));

      const children: AgentPlanStep[] = [];
      for (const child of node.children) {
         if (left <= 0) {
            truncated = true;
            break;
         }
         children.push(convert(child));
      }
      if (children.length) step.children = children;
      return step;
   };

   const root = convert(plan.root);
   return {
      analyzed: plan.analyzed,
      ...(plan.executionTime !== undefined ? { executionTimeMs: plan.executionTime } : {}),
      root,
      ...(truncated ? { truncated: true } : {})
   };
}
