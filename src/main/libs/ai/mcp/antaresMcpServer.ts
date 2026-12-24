import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ANTARES_MCP_NAME } from 'common/libs/aiToolNames';

import { registerHelpTool } from './helpTools';
import { ANTARES_MCP_INSTRUCTIONS } from './instructions';
import { registerPlanTools } from './planTools';
import { filteredReader } from './structureReader';
import { McpSessionContext, registerStructureTools } from './structureTools';
import { registerTabTools } from './tabTools';

export type { McpSessionContext } from './structureTools';
export { ANTARES_MCP_NAME, ANTARES_TOOL_NAMES } from 'common/libs/aiToolNames';

/** One server per agent session, transport-agnostic: the policy's exclusions are applied here, so no tool can bypass them */
export function createAntaresMcpServer (ctx: McpSessionContext): McpServer {
   const server = new McpServer(
      { name: ANTARES_MCP_NAME, version: '1.0.0' },
      { instructions: ANTARES_MCP_INSTRUCTIONS }
   );

   registerStructureTools(server, { ...ctx, reader: filteredReader(ctx.reader, ctx.policy) });
   if (ctx.tabs && ctx.workspaceUid) registerTabTools(server, ctx);
   if (ctx.explain) registerPlanTools(server, ctx);
   registerHelpTool(server, ctx);

   return server;
}
