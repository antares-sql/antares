/** Name of the Antares MCP server in the agent's configuration (tools show up as e.g. `mcp__antares__describe_table`) */
export const ANTARES_MCP_NAME = 'antares';

/** Tools of the Antares MCP server */
export const ANTARES_TOOL_NAMES: readonly string[] = ['list_connections', 'list_schemas', 'search_tables', 'describe_table'];

/**
 * Title formats agents use for MCP tools: `antares: describe_table` (Claude ACP), `antares-describe_table` (Copilot),
 * `mcp__antares__describe_table`, `antares/describe_table`, `antares.describe_table`, or the bare tool name.
 */
const TITLE = new RegExp(`^(?:mcp__)?(?:${ANTARES_MCP_NAME}(?:__|[-./:])\\s*)?([a-z_]+)$`, 'i');

/** The Antares tool a tool call title refers to, or `null` */
export function parseAntaresToolName (title: string | null | undefined): string | null {
   const match = TITLE.exec((title ?? '').trim());
   const name = match?.[1].toLowerCase();
   return name && ANTARES_TOOL_NAMES.includes(name) ? name : null;
}
