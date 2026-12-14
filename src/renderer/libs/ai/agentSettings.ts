import { AiAgentConfig } from 'common/interfaces/ai';
import { AgentPreset, DEFAULT_OLLAMA_ENDPOINT } from 'common/libs/aiAgentPresets';
import { uidGen } from 'common/libs/uidGen';

/** Agent configuration of a preset (one per preset: its id is the preset id); `args` holds only extra arguments */
export const agentFromPreset = (preset: AgentPreset): AiAgentConfig => ({
   id: preset.id,
   name: preset.name,
   command: preset.command,
   args: [],
   env: {},
   preset: preset.id
});

/** Icon of an agent: the logo of its preset (brands.ts has one per preset id), Ollama's for the built-in agent, a robot for custom agents */
export const agentIcon = (agent: Pick<AiAgentConfig, 'kind' | 'preset'>): string =>
   agent.kind === 'ollama' ? 'brand:ollama' : agent.preset ? `brand:${agent.preset}` : 'robot';

/** i18n keys of the problems of an agent configuration */
export function validateAgent (agent: AiAgentConfig): string[] {
   const errors: string[] = [];
   if (!agent.name.trim()) errors.push('ai.nameRequired');
   if (agent.kind === 'ollama') {
      if (!agent.endpoint?.trim()) errors.push('ai.endpointRequired');
      if (!agent.model?.trim()) errors.push('ai.modelRequired');
   }
   else if (!agent.command.trim()) errors.push('ai.commandRequired');
   return errors;
}

/** The built-in agent talking to the local Ollama server; the model is chosen in its dialog */
export const newOllamaAgent = (): AiAgentConfig => ({
   id: uidGen('A'),
   name: 'Ollama',
   command: '',
   args: [],
   env: {},
   kind: 'ollama',
   endpoint: DEFAULT_OLLAMA_ENDPOINT,
   model: ''
});

/** Arguments typed one per line */
export const parseArgs = (text: string): string[] =>
   text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

/** Environment variables typed as `KEY=value` lines */
export function parseEnv (text: string): { env: Record<string, string>; invalid: string[] } {
   const env: Record<string, string> = {};
   const invalid: string[] = [];
   for (const line of text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
      const eq = line.indexOf('=');
      if (eq <= 0) invalid.push(line);
      else env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
   }
   return { env, invalid };
}

export const formatEnv = (env: Record<string, string>): string =>
   Object.entries(env).map(([key, value]) => `${key}=${value}`).join('\n');

/** Phase 1 per-connection choice: the agent sees the structure only */
export const AI_STRUCTURE_ONLY = { preset: 'custom', dataAccess: 'structureOnly' } as const;

/** Whether the AI agent may use a connection (`ConnectionParams.ai`) */
export const isAiAllowed = (ai?: { preset?: string }): boolean => !!ai && !!ai.preset && ai.preset !== 'off';

/** Copy of an agent configuration with a new id and a free "(copy)" name; preset agents stay bound to their preset */
export function duplicateAgent (agent: AiAgentConfig, takenNames: string[]): AiAgentConfig {
   let name = `${agent.name} (copy)`;
   for (let n = 2; takenNames.includes(name); n++) name = `${agent.name} (copy ${n})`;
   return { ...JSON.parse(JSON.stringify(agent)), id: uidGen('A'), name };
}
