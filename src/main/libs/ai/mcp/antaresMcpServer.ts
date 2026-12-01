import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { ANTARES_MCP_INSTRUCTIONS } from './instructions';
import { filteredReader } from './structureReader';
import { McpSessionContext, registerStructureTools, STRUCTURE_TOOL_NAMES } from './structureTools';

export type { McpSessionContext } from './structureTools';

/** Name of the server in the agent's MCP configuration (tools show up as e.g. `mcp__antares__describe_table`) */
export const ANTARES_MCP_NAME = 'antares';

export const ANTARES_TOOL_NAMES: readonly string[] = [...STRUCTURE_TOOL_NAMES];

/** One server per agent session, transport-agnostic: the policy's exclusions are applied here, so no tool can bypass them */
export function createAntaresMcpServer (ctx: McpSessionContext): McpServer {
   const server = new McpServer(
      { name: ANTARES_MCP_NAME, version: '1.0.0' },
      { instructions: ANTARES_MCP_INSTRUCTIONS }
   );

   registerStructureTools(server, { ...ctx, reader: filteredReader(ctx.reader, ctx.policy) });

   return server;
}
