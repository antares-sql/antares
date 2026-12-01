import type { RequestPermissionRequest, RequestPermissionResponse, ToolKind } from '@agentclientprotocol/sdk';

import { ANTARES_MCP_NAME, ANTARES_TOOL_NAMES } from '../mcp/antaresMcpServer';

/** Kinds an Antares tool can be reported with: they only read (refusals and limits are enforced by the MCP server) */
const SAFE_KINDS: (ToolKind | undefined)[] = [undefined, null, 'read', 'search', 'fetch', 'other'];

/**
 * Title formats used by agents for MCP tools: `mcp__antares__describe_table` (Claude),
 * `antares/describe_table`, `antares.describe_table`, `antares: describe_table`, or the bare tool name.
 * The format of each adapter is verified with real agents; keep the matching here.
 */
const TITLE = new RegExp(`^(?:mcp__)?(?:${ANTARES_MCP_NAME}(?:__|[./:])\\s*)?([a-z_]+)$`, 'i');

const isAntaresTool = (title: string | null | undefined) => {
   const match = TITLE.exec((title ?? '').trim());
   return !!match && ANTARES_TOOL_NAMES.includes(match[1].toLowerCase());
};

/**
 * Answer to `session/request_permission`: only Antares tools are allowed (once);
 * the agent's native tools (shell, files, web) are always rejected, otherwise
 * the agent could bypass every rule (e.g. `mysql -e "..."` from a shell).
 */
export function decidePermission (req: RequestPermissionRequest): RequestPermissionResponse {
   const { toolCall, options } = req;
   const allowed = isAntaresTool(toolCall.title) && SAFE_KINDS.includes(toolCall.kind);

   const option = allowed
      ? options.find(o => o.kind === 'allow_once')
      : options.find(o => o.kind === 'reject_once') ?? options.find(o => o.kind === 'reject_always');

   return option
      ? { outcome: { outcome: 'selected', optionId: option.optionId } }
      : { outcome: { outcome: 'cancelled' } };
}
