/** Name of the Antares MCP server in the agent's configuration (tools show up as e.g. `mcp__antares__describe_table`) */
export const ANTARES_MCP_NAME = 'antares';

/** Tools that read the structure */
export const STRUCTURE_TOOL_NAMES: readonly string[] = ['list_connections', 'list_schemas', 'search_tables', 'describe_table'];

/** Tools that work on the query tabs of the workspace (the agent never runs SQL itself) */
export const TAB_TOOL_NAMES: readonly string[] = ['list_tabs', 'read_tab', 'open_query_tab', 'write_to_tab', 'request_tab_access', 'propose_change', 'get_tab_result', 'set_chart'];

/** Plans of queries, estimated: the database plans them, never runs them (only with engines that have plans) */
export const PLAN_TOOL_NAMES: readonly string[] = ['explain_query'];

/** Help about the app itself (features, shortcuts, settings, support) */
export const HELP_TOOL_NAMES: readonly string[] = ['get_app_help'];

/** Tools of the Antares MCP server */
export const ANTARES_TOOL_NAMES: readonly string[] = [...STRUCTURE_TOOL_NAMES, ...TAB_TOOL_NAMES, ...PLAN_TOOL_NAMES, ...HELP_TOOL_NAMES];

/**
 * Title formats agents use for MCP tools: `antares: describe_table` (Claude ACP), `antares-describe_table` (Copilot),
 * `antares_describe_table` (OpenCode), `mcp__antares__describe_table`, `antares/describe_table`,
 * `antares.describe_table`, or the bare tool name.
 */
const TITLE = new RegExp(`^(?:mcp__)?(?:${ANTARES_MCP_NAME}(?:__|[-./:_])\\s*)?([a-z_]+)$`, 'i');

/** The Antares tool a tool call title refers to, or `null` */
export function parseAntaresToolName (title: string | null | undefined): string | null {
   const match = TITLE.exec((title ?? '').trim());
   const name = match?.[1].toLowerCase();
   return name && ANTARES_TOOL_NAMES.includes(name) ? name : null;
}
