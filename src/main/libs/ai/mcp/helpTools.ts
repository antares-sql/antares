import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { buildHelp, fallbackHelpEnvironment, HELP_TOPICS, HelpTopic } from './help';
import { McpSessionContext } from './structureTools';

type ToolResult = { content: { type: 'text'; text: string }[] };
const ok = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });

/**
 * get_app_help: how Antares works, for questions about the app itself. It reads no data, so it is
 * not guarded by the connection's policy; an unknown topic answers with the overview (small models
 * would otherwise retry with other made-up topics).
 */
export function registerHelpTool (server: McpServer, ctx: McpSessionContext) {
   server.registerTool('get_app_help', {
      description: `Help about the Antares app itself: features, shortcuts (including the user's), settings, AI agents, where to report bugs. Not for SQL or the user's database. Topics: ${HELP_TOPICS.join(', ')} (default overview).`,
      inputSchema: { topic: z.enum(HELP_TOPICS).optional().catch(undefined) }
   }, async ({ topic }: { topic?: HelpTopic }) => {
      const env = ctx.help ?? fallbackHelpEnvironment();
      const engine = topic === 'features' ? await ctx.reader.engine().catch((): null => null) : null;
      return ok(buildHelp(topic ?? 'overview', env, engine));
   });
}
