import { AiAgentConfig, AiPresetId } from 'common/interfaces/ai';

/*
 * Known agents (spec §5.1). Listed alphabetically: no agent is favoured or preselected.
 * Per-agent launch differences and hardening live here, never in the renderer.
 */

export interface AgentPreset {
   id: AiPresetId;
   name: string;
   command: string;
   args: string[];
   /** Command that installs the agent's ACP entry point */
   install: string;
   /** Command that logs in (Antares never handles credentials) */
   login: string;
   /** Extra `session/new` `_meta` that disables the agent's native tools and user permission rules */
   newSessionMeta?: Record<string, unknown>;
   /** The agent can't be prevented from using its native tools: offered disabled, with this reason */
   unsafe?: string;
}

export const AGENT_PRESETS: AgentPreset[] = [
   {
      id: 'claude',
      name: 'Claude',
      command: 'claude-agent-acp',
      args: [],
      install: 'npm i -g @agentclientprotocol/claude-agent-acp',
      login: 'claude',
      // claude-agent-acp merges `_meta.claudeCode.options` into the Agent SDK options:
      // no built-in tools (shell, files, web), no user/project settings (their allow rules would run tools unasked),
      // no MCP server but Antares (strictMcpConfig) and no claude.ai account connectors (Drive, Docs...: exfiltration paths)
      newSessionMeta: {
         claudeCode: {
            options: {
               tools: [],
               settingSources: [],
               strictMcpConfig: true,
               env: { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' }
            }
         }
      }
   },
   {
      id: 'gemini',
      name: 'Gemini CLI',
      command: 'gemini',
      args: ['--acp'],
      install: 'npm i -g @google/gemini-cli',
      login: 'gemini'
   },
   {
      id: 'copilot',
      name: 'GitHub Copilot',
      command: 'copilot',
      // Without these flags Copilot runs shell commands and reads files in ACP mode without asking:
      // only the Antares MCP tools are visible, native tools are denied anyway, no built-in GitHub MCP,
      // no AGENTS.md instructions, no automatic access to the temp directory
      args: [
         '--acp',
         '--stdio',
         '--available-tools=antares',
         '--deny-tool=shell',
         '--deny-tool=write',
         '--disable-builtin-mcps',
         '--no-custom-instructions',
         '--disallow-temp-dir'
      ],
      install: 'npm i -g @github/copilot',
      login: 'copilot'
   },
   {
      id: 'opencode',
      name: 'OpenCode',
      command: 'opencode',
      args: ['acp'],
      install: 'npm i -g opencode-ai',
      login: 'opencode auth login',
      // Probe (OpenCode 1.19.6): runs shell commands and reads files without asking; no hardening found yet
      unsafe: 'it runs shell commands and reads files without asking, and Antares cannot turn this off yet'
   }
];

/** Address of a local Ollama server (built-in agent) */
export const DEFAULT_OLLAMA_ENDPOINT = 'http://127.0.0.1:11434';

export const presetFor = (agent: AiAgentConfig): AgentPreset | undefined =>
   agent.preset ? AGENT_PRESETS.find(p => p.id === agent.preset) : undefined;

/**
 * Arguments an agent is launched with. Preset agents always get the preset's arguments (they carry the hardening
 * against native tools, which must not go stale in a saved config or be removed by the user), followed by the
 * user's extra arguments; arguments of the preset found in a saved config (older versions copied them) are dropped.
 */
export function launchArgs (agent: AiAgentConfig): string[] {
   const preset = presetFor(agent);
   if (!preset) return agent.args;
   return [...preset.args, ...agent.args.filter(arg => !preset.args.includes(arg))];
}
