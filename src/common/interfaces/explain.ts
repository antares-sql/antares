/**
 * Plan of a query, the same for every engine: each one translates its own (JSON, text) into this tree, and the
 * interface knows only this.
 */
export interface PlanDetail {
   label: string;
   value: string;
}

export interface PlanNode {
   /** What the step does, in the words of the engine: "Seq Scan", "Hash Join", "ALL"... */
   operation: string;
   /** Table, index or other object it works on */
   object?: string;
   /** Index used, when the engine says it apart from the object */
   index?: string;
   /** Rows the planner expects from this step */
   estimatedRows?: number;
   /** Cost of the step and of its children, in the units of the engine (not comparable between engines) */
   cost?: number;
   /** With the real timings (ANALYZE): rows returned, in all the loops */
   actualRows?: number;
   /** With the real timings: milliseconds of the step and of its children, in all the loops */
   actualTime?: number;
   loops?: number;
   /** Conditions, sort keys and other facts of the engine, as it writes them */
   details: PlanDetail[];
   children: PlanNode[];
}

export interface QueryPlan {
   root: PlanNode;
   /** The query ran: the nodes have real rows and timings */
   analyzed: boolean;
   /** Total milliseconds of the execution, when measured */
   executionTime?: number;
   planningTime?: number;
}

export interface ExplainParams {
   query: string;
   schema?: string;
   /** Connection of the query tab: its temporary tables and open transaction are seen. None: a connection of the pool */
   tabUid?: string;
   autocommit?: boolean;
   /** Runs the query to measure the real timings */
   analyze?: boolean;
   /** Asked by the AI agent: the client refuses what planning would read outside the database (files, URLs) */
   forAgent?: boolean;
}
