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
   /** Extra arguments that would undo the hardening: dropped at launch. `true` = the flag takes values */
   blockedArgs?: Record<string, boolean>;
}

export const AGENT_PRESETS: AgentPreset[] = [
   {
      id: 'claude',
      name: 'Claude',
      command: 'claude-agent-acp',
      args: [],
      install: 'npm i -g @agentclientprotocol/claude-agent-acp',
      // The adapter bundles Claude Code: `--cli` runs it, so logging in doesn't need Claude Code installed.
      // `--claudeai` = Claude subscription (also the default), never API billing
      login: 'claude-agent-acp --cli auth login --claudeai',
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
      login: 'gemini',
      // Never probed, no hardening; individual accounts moved to Antigravity CLI (June 2026): hidden until verified
      unsafe: 'Antares has not verified that it can stop it from using its own tools'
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
      // Deny rules win over every allow, but these would make native tools, directories or other MCP servers available
      blockedArgs: {
         '--available-tools': true,
         '--allow-tool': true,
         '--allow-url': true,
         '--add-dir': true,
         '--additional-mcp-config': true,
         '--enable-mcp-server': true,
         '--allow-all': false,
         '--allow-all-tools': false,
         '--allow-all-paths': false,
         '--allow-all-urls': false,
         '--yolo': false,
         '--enable-all-github-mcp-tools': false
      },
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

/** User guides on the website: the overview, and one page per agent */
export const AI_GUIDE_URL = 'https://antares-sql.app/docs/ai-agents/';
const GUIDE_PAGES: Partial<Record<AiPresetId | 'ollama', string>> = {
   claude: 'claude/',
   copilot: 'copilot/',
   ollama: 'ollama/'
};

/** Guide of an agent: its own page, or the overview (custom agents, agents without a page) */
export function agentGuideUrl (agent: Pick<AiAgentConfig, 'kind' | 'preset'>): string {
   const page = GUIDE_PAGES[agent.kind === 'ollama' ? 'ollama' : agent.preset];
   return page ? AI_GUIDE_URL + page : `${AI_GUIDE_URL}#custom-agents`;
}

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
   const { kept } = splitExtraArgs(agent.args, preset);
   return [...preset.args, ...kept.filter(arg => !preset.args.includes(arg))];
}

/** Extra arguments of a preset agent that are dropped because they would undo its hardening (shown in the settings) */
export function ignoredArgs (agent: AiAgentConfig): string[] {
   const preset = presetFor(agent);
   return preset ? splitExtraArgs(agent.args, preset).ignored : [];
}

function splitExtraArgs (args: string[], preset: AgentPreset): { kept: string[]; ignored: string[] } {
   const blocked = preset.blockedArgs ?? {};
   const kept: string[] = [];
   const ignored: string[] = [];
   for (let i = 0; i < args.length; i++) {
      const [flag, inlineValue] = args[i].split(/=(.*)/s);
      if (!(flag in blocked)) {
         kept.push(args[i]);
         continue;
      }
      ignored.push(args[i]);
      // `--flag a b`: the values go with it
      if (blocked[flag] && inlineValue === undefined) {
         while (i + 1 < args.length && !args[i + 1].startsWith('-'))
            ignored.push(args[++i]);
      }
   }
   return { kept, ignored };
}
