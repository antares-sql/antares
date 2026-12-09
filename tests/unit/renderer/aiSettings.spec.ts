import { describe, expect, it } from 'vitest';

import { AGENT_PRESETS } from '../../../src/common/libs/aiAgentPresets';
import { agentFromPreset, formatEnv, isAiSettingsVisible, parseArgs, parseEnv, validateAgent } from '../../../src/renderer/libs/ai/agentSettings';

const claude = AGENT_PRESETS.find(p => p.id === 'claude');

describe('AI agent settings', () => {
   it('builds agent from preset with preset id', () => {
      expect(agentFromPreset(claude)).toEqual({ id: 'claude', name: 'Claude', command: 'claude-agent-acp', args: [], env: {}, preset: 'claude' });
   });

   it('rejects empty name and command', () => {
      expect(validateAgent({ id: 'x', name: ' ', command: '', args: [], env: {} })).toEqual(['ai.nameRequired', 'ai.commandRequired']);
   });

   it('accepts a valid agent with empty env', () => {
      expect(validateAgent({ id: 'x', name: 'Mine', command: 'my-agent', args: [], env: {} })).toEqual([]);
   });

   it('parses arguments one per line', () => {
      expect(parseArgs('--acp\n\n  --stdio  \n')).toEqual(['--acp', '--stdio']);
   });

   it('parses env lines', () => {
      expect(parseEnv('A=1\n\nB = x=y \n')).toEqual({ env: { A: '1', B: 'x=y' }, invalid: [] });
   });

   it('rejects env line without =', () => {
      expect(parseEnv('A=1\nNOPE').invalid).toEqual(['NOPE']);
   });

   it('formats env back to lines', () => {
      expect(formatEnv({ A: '1', B: 'x=y' })).toBe('A=1\nB=x=y');
   });

   it('settings are visible only in prerelease or development builds', () => {
      expect(isAiSettingsVisible('0.7.36-beta.4', false)).toBe(true);
      expect(isAiSettingsVisible('0.7.36', false)).toBe(false);
      expect(isAiSettingsVisible('0.7.36', true)).toBe(true);
   });

   it('settings visibility survives a missing version', () => {
      expect(isAiSettingsVisible(undefined, false)).toBe(false);
   });
});

describe('AI agent duplicate', () => {
   it('duplicate gets a new id and a copy name', async () => {
      const { duplicateAgent } = await import('../../../src/renderer/libs/ai/agentSettings');
      const original = { id: 'a1', name: 'Mine', command: 'x', args: ['--a'], env: { K: 'v' } };
      const copy = duplicateAgent(original, ['Mine', 'Mine (copy)']);
      expect(copy).toMatchObject({ name: 'Mine (copy 2)', command: 'x', args: ['--a'], env: { K: 'v' } });
      expect(copy.id).not.toBe('a1');
      copy.args.push('--b');
      expect(original.args).toEqual(['--a']);
   });

   it('duplicate of a preset agent keeps the preset (and its hardening)', async () => {
      const { duplicateAgent } = await import('../../../src/renderer/libs/ai/agentSettings');
      const copy = duplicateAgent({ id: 'copilot', name: 'GitHub Copilot', command: 'copilot', args: [], env: {}, preset: 'copilot' }, ['GitHub Copilot']);
      expect(copy).toMatchObject({ preset: 'copilot', name: 'GitHub Copilot (copy)', args: [] });
      expect(copy.id).not.toBe('copilot');
   });
});

describe('AI built-in Ollama agent settings', () => {
   it('a new Ollama agent points to the local server and has no model yet', async () => {
      const { newOllamaAgent } = await import('../../../src/renderer/libs/ai/agentSettings');
      expect(newOllamaAgent()).toMatchObject({ kind: 'ollama', name: 'Ollama', endpoint: 'http://127.0.0.1:11434', model: '', command: '' });
   });

   it('an Ollama agent needs an address and a model, not a command', async () => {
      const { validateAgent } = await import('../../../src/renderer/libs/ai/agentSettings');
      const agent = { id: 'o', name: 'Ollama', command: '', args: [] as string[], env: {}, kind: 'ollama' as const, endpoint: '', model: '' };
      expect(validateAgent(agent)).toEqual(['ai.endpointRequired', 'ai.modelRequired']);
      expect(validateAgent({ ...agent, endpoint: 'http://127.0.0.1:11434', model: 'qwen3:8b' })).toEqual([]);
   });
});
