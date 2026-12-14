/* eslint-disable camelcase */ // MCP parameter names (tab_id, preview_sql) are snake_case for the agent
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AiTabAction } from 'common/interfaces/ai';
import { CHART_TYPES, ChartConfig, ChartType } from 'common/interfaces/charts';
import { isAiEnabled } from 'common/libs/aiPolicy';
import { z } from 'zod';

import { McpSessionContext } from './structureTools';

/** Longest SQL accepted from the agent in one call */
export const MAX_TOOL_SQL = 200000;
/** The user answers an access request in the chat: give them time */
export const ACCESS_REQUEST_TIMEOUT = 120000;

const REFUSAL_OFF = 'AI access is disabled for this connection. Ask the user to enable it in the connection\'s AI settings.';
const REFUSAL_SIZE = `SQL too long (max ${MAX_TOOL_SQL} characters).`;

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
const ok = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }] });
const refuse = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });

/** Registers the tools that work on the query tabs: they ask the renderer, the SQL is never run here */
export function registerTabTools (server: McpServer, ctx: McpSessionContext) {
   const forward = async (sqls: string[], action: AiTabAction, timeoutMs?: number): Promise<ToolResult> => {
      if (!isAiEnabled(ctx.policy)) return refuse(REFUSAL_OFF);
      if (sqls.some(sql => (sql ?? '').length > MAX_TOOL_SQL)) return refuse(REFUSAL_SIZE);
      try {
         return ok(await ctx.tabs.request(ctx.workspaceUid, action, timeoutMs));
      }
      catch (err) {
         return refuse((err as Error).message);
      }
   };

   server.registerTool('list_tabs', {
      description: 'Query tabs open in the user\'s workspace: id, name, whether you have access, which one is active. You can read and write only tabs you have access to.'
   }, () => forward([], { action: 'list' }));

   server.registerTool('read_tab', {
      description: 'SQL of a query tab you have access to, with its version (pass it to write_to_tab).',
      inputSchema: { tab_id: z.string() }
   }, ({ tab_id }: { tab_id: string }) => forward([], { action: 'read', tabUid: tab_id }));

   server.registerTool('open_query_tab', {
      description: 'Opens a new query tab with your SQL for the user, with access for you. You cannot run it: the user does. Returns the tab id and version.',
      inputSchema: { sql: z.string(), title: z.string().optional() }
   }, ({ sql, title }: { sql: string; title?: string }) => forward([sql], { action: 'open', sql, title: title || 'AI query' }));

   server.registerTool('write_to_tab', {
      description: 'Replaces the SQL of a tab you have access to. Pass the version from your last read_tab/open_query_tab/write_to_tab: if the user changed the tab since, the write is refused and you must read it again.',
      inputSchema: { tab_id: z.string(), sql: z.string(), version: z.string() }
   }, ({ tab_id, sql, version }: { tab_id: string; sql: string; version: string }) =>
      forward([sql], { action: 'write', tabUid: tab_id, sql, version }));

   server.registerTool('request_tab_access', {
      description: 'Asks the user for access to one of their query tabs (from list_tabs), explaining why. Waits for the answer.',
      inputSchema: { tab_id: z.string(), reason: z.string() }
   }, ({ tab_id, reason }: { tab_id: string; reason: string }) =>
      forward([], { action: 'request', tabUid: tab_id, reason }, ACCESS_REQUEST_TIMEOUT));

   server.registerTool('propose_change', {
      description: 'Use for ANY change to data or structure (INSERT, UPDATE, DELETE, DDL). Opens the change in a new tab for the user, who reviews and runs it. preview_sql must be a SELECT of the rows the change affects.',
      inputSchema: { sql: z.string(), reason: z.string(), preview_sql: z.string() }
   }, ({ sql, reason, preview_sql }: { sql: string; reason: string; preview_sql: string }) =>
      forward([sql, preview_sql], { action: 'propose', sql, reason, previewSql: preview_sql }));

   server.registerTool('get_tab_result', {
      description: 'Outcome of the user\'s last run of a tab you have access to: affected rows, row count or error (null if not run yet). Never the rows themselves.',
      inputSchema: { tab_id: z.string() }
   }, ({ tab_id }: { tab_id: string }) => forward([], { action: 'result', tabUid: tab_id }));

   server.registerTool('set_chart', {
      description: 'Shows the result of a tab you have access to as a chart. You pass only the chart type and column names: you never see the data. ' +
         'Write aggregations (SUM, COUNT, GROUP BY) in the SQL: the chart draws the rows as they are. ' +
         'Types: line (date or ordered X), bar (categories), scatter (two numbers), pie (few categories, one Y), kpi (one row, one value: x and y the same column). ' +
         'series_by: a column whose values make a line or bar each (e.g. GROUP BY month, store). ' +
         'stacked: line or bar series on top of each other (parts of a total); horizontal: bars across (long category names); area: lines filled. ' +
         'Columns are named as in the result (the alias when there is one): give the columns distinct names. ' +
         'Before the user runs the query the chart is kept and shown at the first run; after a run, columns not in the result are refused.',
      inputSchema: {
         tab_id: z.string(),
         type: z.enum(CHART_TYPES as [ChartType, ...ChartType[]]),
         x: z.string().min(1),
         y: z.array(z.string().min(1)).min(1).max(8),
         series_by: z.string().min(1).optional(),
         result_index: z.number().int().min(0).optional(),
         stacked: z.boolean().optional(),
         horizontal: z.boolean().optional(),
         area: z.boolean().optional()
      }
   }, ({ tab_id, type, x, y, series_by, result_index, stacked, horizontal, area }: {
      tab_id: string; type: ChartType; x: string; y: string[]; series_by?: string; result_index?: number; stacked?: boolean; horizontal?: boolean; area?: boolean;
   }) => {
      const chart: ChartConfig = {
         v: 1,
         type,
         x,
         y,
         ...(series_by ? { seriesBy: series_by } : {}),
         ...(result_index ? { resultIndex: result_index } : {}),
         ...(stacked ? { stacked: true } : {}),
         ...(horizontal ? { horizontal: true } : {}),
         ...(area ? { area: true } : {})
      };
      return forward([], { action: 'chart', tabUid: tab_id, chart });
   });
}
