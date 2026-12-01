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
