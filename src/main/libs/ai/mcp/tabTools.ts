/* eslint-disable camelcase */ // MCP parameter names (tab_id, preview_sql) are snake_case for the agent
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AiTabAction } from 'common/interfaces/ai';
import { isAiEnabled } from 'common/libs/aiPolicy';
import { z } from 'zod';

import { McpSessionContext } from './structureTools';

/** Longest SQL accepted from the agent in one call */
export const MAX_TOOL_SQL = 200000;

const REFUSAL_OFF = 'AI access is disabled for this connection. Ask the user to enable it in the connection\'s AI settings.';
const REFUSAL_SIZE = `SQL too long (max ${MAX_TOOL_SQL} characters).`;

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
const ok = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }] });
const refuse = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });

/** Registers the tools that work on the query tabs: they only ask the renderer, the SQL is never run here */
export function registerTabTools (server: McpServer, ctx: McpSessionContext) {
   const forward = (sqls: string[], action: AiTabAction) => async (): Promise<ToolResult> => {
      if (!isAiEnabled(ctx.policy)) return refuse(REFUSAL_OFF);
      if (sqls.some(sql => (sql ?? '').length > MAX_TOOL_SQL)) return refuse(REFUSAL_SIZE);
      try {
         return ok(await ctx.tabs.request(ctx.workspaceUid, action));
      }
      catch (err) {
         return refuse((err as Error).message);
      }
   };

   server.registerTool('open_query_tab', {
      description: 'Opens a new query tab with your SQL for the user. You cannot run it: the user does. Returns the tab id.',
      inputSchema: { sql: z.string(), title: z.string().optional() }
   }, ({ sql, title }: { sql: string; title?: string }) => forward([sql], { action: 'open', sql, title: title || 'AI query' })());

   server.registerTool('write_to_tab', {
      description: 'Replaces the SQL of one of your AI tabs (only while the user has not taken control of it).',
      inputSchema: { tab_id: z.string(), sql: z.string() }
   }, ({ tab_id: tabUid, sql }: { tab_id: string; sql: string }) => forward([sql], { action: 'write', tabUid, sql })());

   server.registerTool('propose_change', {
      description: 'Use for ANY change to data or structure (INSERT, UPDATE, DELETE, DDL). Opens the change in a tab waiting for the user, who reviews and runs it. preview_sql must be a SELECT of the rows the change affects.',
      inputSchema: { sql: z.string(), reason: z.string(), preview_sql: z.string() }
   }, ({ sql, reason, preview_sql: previewSql }: { sql: string; reason: string; preview_sql: string }) =>
      forward([sql, previewSql], { action: 'propose', sql, reason, previewSql })());

   server.registerTool('suggest_edit', {
      description: 'Suggests a new version of the SQL in the user\'s active query tab; the user accepts or dismisses it in the chat.',
      inputSchema: { sql: z.string(), reason: z.string() }
   }, ({ sql, reason }: { sql: string; reason: string }) => forward([sql], { action: 'suggest', sql, reason })());

   server.registerTool('get_tab_result', {
      description: 'Outcome of the user\'s last run of one of your tabs: state, affected rows, row count or error (null if not run yet).',
      inputSchema: { tab_id: z.string() }
   }, ({ tab_id: tabUid }: { tab_id: string }) => forward([], { action: 'result', tabUid })());
}
