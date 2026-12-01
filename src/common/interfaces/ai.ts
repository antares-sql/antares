/** AI agent integration (ACP + MCP): types shared by main and renderer */

export type AiPreset = 'off' | 'development' | 'sensitive' | 'custom';

/** What the agent may read: data of every table, data of approved tables only, or the structure alone */
export type AiDataAccess = 'allowed' | 'perTable' | 'structureOnly';

/** Per-connection rules applied by the Antares MCP server (never by the prompt) */
export interface AiConnectionPolicy {
   preset: AiPreset;
   dataAccess: AiDataAccess;
   /** Tables invisible to the agent, structure included: `schema.table`, or `table` alone for every schema */
   excludedTables: string[];
   /** Server-side query timeout */
   timeoutMs: number;
   /** Rows returned to the agent */
   maxRows: number;
   /** Plan cost above which the user confirms the query, `null` = no check */
   planCostThreshold: number | null;
   /** When a Run of an AI tab asks for confirmation */
   confirmRun: 'destructive' | 'always';
}

/** Agents with a known launch configuration (common/libs/aiAgentPresets.ts) */
export type AiPresetId = 'claude' | 'copilot' | 'gemini' | 'opencode';

/** An ACP agent launched as a child process (stdio JSON-RPC) */
export interface AiAgentConfig {
   id: string;
   name: string;
   command: string;
   args: string[];
   env: Record<string, string>;
   /** Set for agents created from a preset: main applies the preset's hardening */
   preset?: AiPresetId;
}

export type AiErrorCode =
   | 'agent-not-found'
   | 'agent-start-timeout'
   | 'agent-init-timeout'
   | 'agent-exited'
   | 'agent-protocol'
   | 'agent-auth-required'
   | 'mcp-http-unsupported'
   | 'ai-disabled'
   /** A preset known to run native tools without asking */
   | 'agent-unsafe';

/** Part of a prompt: the user's text, the context line, or a document (the active query tab) */
export type AiPromptBlock =
   | { type: 'text'; text: string }
   | { type: 'resource'; uri: string; mimeType: 'text/x-sql' | 'text/plain'; text: string; title: string };

/** Context element shown as a removable chip above the chat input */
export type AiContextChipId = 'connection' | 'schema' | 'tab';

/** Sent from main to the renderer for each workspace session */
export interface AiSessionEvent {
   workspaceUid: string;
   kind: 'update' | 'error' | 'ended';
   /** ACP `session/update` payload */
   update?: unknown;
   error?: { code: AiErrorCode; message: string };
}
