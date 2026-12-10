import type { RequestPermissionRequest, RequestPermissionResponse, ToolKind } from '@agentclientprotocol/sdk';
import { parseAntaresToolName } from 'common/libs/aiToolNames';

/** Kinds an Antares tool can be reported with: they only read (refusals and limits are enforced by the MCP server) */
const SAFE_KINDS: (ToolKind | undefined)[] = [undefined, null, 'read', 'search', 'fetch', 'other'];

/**
 * Answer to `session/request_permission`: only Antares tools are allowed (once);
 * the agent's native tools (shell, files, web) are always rejected, otherwise
 * the agent could bypass every rule (e.g. `mysql -e "..."` from a shell).
 * Not a security boundary: title and kind are declared by the agent, which may also run tools without asking.
 * The real limits are the launch presets (no built-in tools, `unsafe` presets refused) and the missing fs/terminal.
 */
export function decidePermission (req: RequestPermissionRequest): RequestPermissionResponse {
   const { toolCall, options } = req;
   const allowed = parseAntaresToolName(toolCall.title) !== null && SAFE_KINDS.includes(toolCall.kind);

   const option = allowed
      ? options.find(o => o.kind === 'allow_once')
      : options.find(o => o.kind === 'reject_once') ?? options.find(o => o.kind === 'reject_always');

   return option
      ? { outcome: { outcome: 'selected', optionId: option.optionId } }
      : { outcome: { outcome: 'cancelled' } };
}
