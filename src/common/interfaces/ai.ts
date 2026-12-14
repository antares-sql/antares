import { ChartConfig } from './charts';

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
   /** acp (default): an external agent speaking ACP; ollama: the built-in agent talking to an Ollama server */
   kind?: 'acp' | 'ollama';
   /** Built-in agent: Ollama server address, e.g. http://127.0.0.1:11434 */
   endpoint?: string;
   /** Built-in agent: model name */
   model?: string;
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
   | 'agent-unsafe'
   /** Agent CLIs cannot run inside the strictly confined Snap */
   | 'agent-snap'
   /** Flatpak without the org.freedesktop.Flatpak permission: agents cannot start on the host */
   | 'agent-flatpak'
   /** The model cannot call tools (built-in agent) */
   | 'model-no-tools';

/** Part of a prompt: the user's text, the context line, or a document (the active query tab) */
export type AiPromptBlock =
   | { type: 'text'; text: string }
   | { type: 'resource'; uri: string; mimeType: 'text/x-sql' | 'text/plain'; text: string; title: string };

/** Context element shown as a removable chip above the chat input */
export type AiContextChipId = 'schema' | 'tab';

/** What an MCP tool asks the renderer to do with the query tabs of its workspace */
export type AiTabAction =
   | { action: 'list' }
   | { action: 'read'; tabUid: string }
   | { action: 'open'; sql: string; title: string }
   | { action: 'write'; tabUid: string; sql: string; version: string }
   | { action: 'propose'; sql: string; reason: string; previewSql: string }
   | { action: 'request'; tabUid: string; reason: string }
   | { action: 'result'; tabUid: string }
   | { action: 'chart'; tabUid: string; chart: ChartConfig };

export interface AiTabRequest { requestId: string; workspaceUid: string; request: AiTabAction }

export type AiTabResponse =
   | { requestId: string; ok: true; result: unknown }
   | { requestId: string; ok: false; error: string };

/** AI side of a query tab: whether the agent may read and write it (it never runs it) */
export interface AiTabState {
   access: boolean;
   /** Opened by the agent (open_query_tab, propose_change): counts toward its tab limit */
   byAgent?: boolean;
   /** Label of the tab given by the agent */
   title?: string;
   reason?: string;
   previewSql?: string;
   /** Last write of the agent (the editor flashes the changed lines) */
   lastWriteAt?: number;
   /** `columns`: names of the columns of each result set with rows (structure, never values), to check set_chart */
   lastRun?: { status: 'success' | 'error'; affectedRows: number | null; rows: number; error?: string; sql: string; at: number; columns?: string[][] };
}

/** A model the agent can use */
export interface AiModelOption {
   id: string;
   name: string;
   description?: string;
}

/** Models of an agent session and the one in use */
export interface AiModelState {
   options: AiModelOption[];
   current: string | null;
}

/** Sent from main to the renderer for each workspace session */
export interface AiSessionEvent {
   workspaceUid: string;
   kind: 'update' | 'error' | 'ended' | 'models';
   /** ACP `session/update` payload */
   update?: unknown;
   error?: { code: AiErrorCode; message: string };
   /** kind `models`: the agent of the session and its models */
   agentId?: string;
   models?: AiModelState;
}
