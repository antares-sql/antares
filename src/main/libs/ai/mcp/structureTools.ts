import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AiConnectionPolicy } from 'common/interfaces/ai';
import { QueryPlan } from 'common/interfaces/explain';
import { isAiEnabled } from 'common/libs/aiPolicy';
import { z } from 'zod';

import type { TabBridge } from '../tabBridge';
import type { HelpEnvironment } from './help';
import { AiTableSummary, StructureReader } from './structureReader';

export interface McpSessionContext {
   connectionName: string;
   /** Already filtered by the policy (see createAntaresMcpServer) */
   reader: StructureReader;
   policy: AiConnectionPolicy;
   defaultSchema: string | null;
   /** Workspace of the session and the bridge to its tabs (tab tools are registered only with both) */
   workspaceUid?: string;
   tabs?: TabBridge;
   /** Estimated plan of a statement on a connection of the pool (explain_query is registered only with it) */
   explain?: (sql: string, schema: string | null) => Promise<QueryPlan>;
   /** The running app, for get_app_help (version, packaging, shortcuts in use); a fallback without it */
   help?: HelpEnvironment;
}

export const STRUCTURE_TOOL_NAMES = ['list_connections', 'list_schemas', 'search_tables', 'describe_table'] as const;

export const SEARCH_DEFAULT_LIMIT = 50;
export const SEARCH_MAX_LIMIT = 200;
export const DDL_MAX_LENGTH = 20000;
export const DDL_TRUNCATED_MARK = '\n-- [truncated by Antares]';

const REFUSAL_OFF = 'AI access is disabled for this connection. Ask the user to enable it in the connection\'s AI settings.';
const refusalTable = (schema: string, table: string) => `Table \`${schema}.${table}\` not found. Use search_tables to list available tables.`;
const refusalSchema = (schema: string) => `Schema \`${schema}\` not found. Use list_schemas.`;

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const ok = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
const refuse = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });

/** Runs a tool only when AI is enabled on the connection; refusals are tool results, never transport errors */
const guarded = <A>(ctx: McpSessionContext, fn: (args: A) => Promise<ToolResult>) => async (args: A): Promise<ToolResult> => {
   if (!isAiEnabled(ctx.policy)) return refuse(REFUSAL_OFF);
   return fn(args);
};

export function registerStructureTools (server: McpServer, ctx: McpSessionContext) {
   const { reader } = ctx;

   const hasSchema = async (schema: string) => (await reader.listSchemas()).includes(schema);

   server.registerTool('list_connections', {
      description: 'The database connection of this session: name, engine and server version. Use the engine to pick the SQL dialect.'
   }, guarded(ctx, async () => {
      const { client, version } = await reader.engine();
      return ok([{ name: ctx.connectionName, engine: client, version }]);
   }));

   server.registerTool('list_schemas', {
      description: 'Schemas (databases) of the connection, and the one selected by the user.'
   }, guarded(ctx, async () => ok({ schemas: await reader.listSchemas(), default: ctx.defaultSchema })));

   server.registerTool('search_tables', {
      description: `Tables and views whose name or comment contains \`query\` (case-insensitive), paginated (limit max ${SEARCH_MAX_LIMIT}). Without \`schema\`, searches the user's selected schema, or every schema if none is selected.`,
      inputSchema: {
         query: z.string().optional(),
         schema: z.string().optional(),
         offset: z.number().int().min(0).optional(),
         limit: z.number().int().optional()
      }
   }, guarded(ctx, async ({ query, schema, offset, limit }: { query?: string; schema?: string; offset?: number; limit?: number }) => {
      const target = schema ?? ctx.defaultSchema;
      if (target !== null && target !== undefined && !(await hasSchema(target))) return refuse(refusalSchema(target));

      const schemas = target ? [target] : await reader.listSchemas();
      const needle = (query ?? '').toLowerCase();
      const matches: AiTableSummary[] = [];
      for (const s of schemas) {
         for (const t of await reader.listTables(s)) {
            if (!needle || t.name.toLowerCase().includes(needle) || t.comment.toLowerCase().includes(needle))
               matches.push(t);
         }
      }

      const from = offset ?? 0;
      const size = Math.min(Math.max(limit ?? SEARCH_DEFAULT_LIMIT, 1), SEARCH_MAX_LIMIT);
      return ok({ total: matches.length, offset: from, tables: matches.slice(from, from + size) });
   }));

   server.registerTool('describe_table', {
      description: 'Columns, indexes, foreign keys, comment and DDL of a table or view.',
      inputSchema: { schema: z.string(), table: z.string() }
   }, guarded(ctx, async ({ schema, table }: { schema: string; table: string }) => {
      const description = await reader.describeTable(schema, table);
      if (!description) return refuse(refusalTable(schema, table));

      const ddl = description.ddl && description.ddl.length > DDL_MAX_LENGTH
         ? description.ddl.slice(0, DDL_MAX_LENGTH) + DDL_TRUNCATED_MARK
         : description.ddl;

      return ok({ ...description, ddl });
   }));
}
