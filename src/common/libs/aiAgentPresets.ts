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
      // no built-in tools (shell, files, web) and no user/project settings (their allow rules would run tools unasked)
      newSessionMeta: { claudeCode: { options: { tools: [], settingSources: [] } } }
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
      args: ['--acp', '--stdio'],
      install: 'npm i -g @github/copilot',
      login: 'copilot'
   },
   {
      id: 'opencode',
      name: 'OpenCode',
      command: 'opencode',
      args: ['acp'],
      install: 'npm i -g opencode-ai',
      login: 'opencode auth login'
   }
];

export const presetFor = (agent: AiAgentConfig): AgentPreset | undefined =>
   agent.preset ? AGENT_PRESETS.find(p => p.id === agent.preset) : undefined;
