import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ClientCode } from 'common/interfaces/antares';
import { isAiEnabled, isExcludedTableName, isTableExcluded } from 'common/libs/aiPolicy';
import { planForAgent, sqlNames } from 'common/libs/explain/forAgent';
import { querySplitter } from 'common/libs/sqlScanner';
import { changesData } from 'common/libs/sqlStatementSummary';
import { z } from 'zod';

import { McpSessionContext } from './structureTools';
import { MAX_TOOL_SQL } from './tabTools';

const REFUSAL_OFF = 'AI access is disabled for this connection. Ask the user to enable it in the connection\'s AI settings.';
const REFUSAL_HIDDEN = 'The query reads tables that are not available to you.';
const REFUSAL_HIDDEN_ERROR = 'The database could not plan the query; its error names tables that are not available to you.';
const REFUSAL_ATTACHED = 'The query reads an attached database: it belongs to another connection, not available to you.';

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
const ok = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
const refuse = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });

/**
 * explain_query: the estimated plan of a query. The query never runs (no ANALYZE) and is planned on a connection of
 * the pool, never on a tab of the user, so no transaction of theirs is touched. Only one statement that reads.
 */
export function registerPlanTools (server: McpServer, ctx: McpSessionContext) {
   /** Names a step of the plan may read: those of the query and the tables the agent sees */
   const knownNames = async (names: string[]) => {
      const tables: string[] = [];
      for (const schema of await ctx.reader.listSchemas()) {
         for (const table of await ctx.reader.listTables(schema))
            if (!isTableExcluded(ctx.policy, schema, table.name)) tables.push(table.name);
      }
      const known = new Set([...names, ...tables].map(name => name.toLowerCase()));
      return (name: string) => known.has(name.toLowerCase());
   };

   server.registerTool('explain_query', {
      description: 'Estimated plan of a query (the database plans it, never runs it): steps, tables, indexes used, estimated rows and cost. ' +
         'Use it to check whether a query uses indexes or reads whole tables, and to compare rewrites. One SELECT on the tables of the database (not on files or URLs); values in conditions are shown as ?. Never rows.',
      inputSchema: { sql: z.string(), schema: z.string().optional() }
   }, async ({ sql, schema }: { sql: string; schema?: string }) => {
      if (!isAiEnabled(ctx.policy)) return refuse(REFUSAL_OFF);
      if ((sql ?? '').length > MAX_TOOL_SQL) return refuse(`SQL too long (max ${MAX_TOOL_SQL} characters).`);

      const { client } = await ctx.reader.engine();
      const statements = querySplitter(sql ?? '', client as ClientCode).map(statement => statement.trim().replace(/;\s*$/, '')).filter(Boolean);
      if (statements.length !== 1) return refuse('Pass exactly one statement.');
      const [statement] = statements;
      if (/^\s*\(?\s*(?:EXPLAIN|ANALYZE|DESCRIBE|DESC)\b/i.test(statement)) return refuse('Pass the query itself, without EXPLAIN: the tool explains it.');
      if (changesData(statement, client as ClientCode)) return refuse('Only queries that read data can be explained. For changes use propose_change.');

      const target = schema ?? ctx.defaultSchema;
      if (target && !(await ctx.reader.listSchemas()).includes(target)) return refuse(`Schema \`${target}\` not found. Use list_schemas.`);

      const hidden = (name: string) => isExcludedTableName(ctx.policy, name);
      // Names of the query, quoted or not: a hidden table among them stops the tool before the database is asked
      const names = sqlNames(statement);
      if (names.some(hidden)) return refuse(REFUSAL_HIDDEN);
      const attached = new Set(((await ctx.reader.attachedDatabases?.()) ?? []).map(name => name.toLowerCase()));
      if (names.some(name => attached.has(name.toLowerCase()))) return refuse(REFUSAL_ATTACHED);

      try {
         const plan = planForAgent(await ctx.explain(statement, target ?? null), { hidden, rows: false, known: await knownNames(names) });
         return plan ? ok(plan) : refuse(REFUSAL_HIDDEN);
      }
      catch (err) {
         // Engines suggest names (Did you mean "secret"?, HINT): one of a hidden table is not passed on
         const message = String((err as Error)?.message ?? err);
         return refuse(sqlNames(message).some(hidden) ? REFUSAL_HIDDEN_ERROR : message);
      }
   });
}
