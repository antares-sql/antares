import * as os from 'os';
import { afterEach, describe, expect, it } from 'vitest';

import { AGENT_PRESETS, agentGuideUrl, AI_GUIDE_URL, ignoredArgs, launchArgs, presetFor } from '../../../src/common/libs/aiAgentPresets';
import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { AcpSession } from '../../../src/main/libs/ai/acp/acpSession';
import { fakeAgentConfig } from '../../helpers/fakeAgentScripts';
import { fakeReader } from './fakeReader';

let session: AcpSession | null = null;

afterEach(async () => {
   await session?.stop();
   session = null;
});

describe('agent presets', () => {
   it('presets are sorted by name', () => {
      const names = AGENT_PRESETS.map(p => p.name);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
      expect(AGENT_PRESETS.map(p => p.id).sort()).toEqual(['claude', 'copilot', 'gemini', 'opencode']);
   });

   it('presetFor finds by preset id', () => {
      expect(presetFor({ id: 'x', name: 'My Claude', command: 'c', args: [], env: {}, preset: 'claude' })?.id).toBe('claude');
   });

   it('preset agents always launch with the preset arguments, plus the extra ones', () => {
      const copilot = AGENT_PRESETS.find(p => p.id === 'copilot');
      // A config saved by an older version: a stale copy of the preset arguments
      const saved = { id: 'copilot', name: 'Copilot', command: 'copilot', args: ['--acp', '--stdio', '--model', 'x'], env: {}, preset: 'copilot' as const };
      expect(launchArgs(saved)).toEqual([...copilot.args, '--model', 'x']);
      expect(launchArgs({ ...saved, args: [] })).toEqual(copilot.args);
   });

   it('extra arguments that would undo the hardening are dropped', () => {
      const copilot = AGENT_PRESETS.find(p => p.id === 'copilot');
      const agent = {
         id: 'copilot',
         name: 'Copilot',
         command: 'copilot',
         args: ['--available-tools', 'view', 'shell', '--model', 'x', '--yolo', '--add-dir=/home', '--allow-tool=shell(ls)', '--no-color'],
         env: {},
         preset: 'copilot' as const
      };
      expect(launchArgs(agent)).toEqual([...copilot.args, '--model', 'x', '--no-color']);
      expect(ignoredArgs(agent)).toEqual(['--available-tools', 'view', 'shell', '--yolo', '--add-dir=/home', '--allow-tool=shell(ls)']);
      // Custom agents are the user's business
      expect(ignoredArgs({ ...agent, preset: undefined })).toEqual([]);
   });

   it('every agent has a guide on the website', () => {
      expect(agentGuideUrl({ preset: 'claude' })).toBe(`${AI_GUIDE_URL}claude/`);
      expect(agentGuideUrl({ kind: 'ollama' })).toBe(`${AI_GUIDE_URL}ollama/`);
      expect(agentGuideUrl({})).toBe(`${AI_GUIDE_URL}#custom-agents`);
      for (const preset of AGENT_PRESETS.filter(p => !p.unsafe))
         expect(agentGuideUrl({ preset: preset.id })).toBe(`${AI_GUIDE_URL}${preset.id}/`);
   });

   it('opencode and gemini are unsafe until they are hardened', () => {
      expect(AGENT_PRESETS.filter(p => p.unsafe).map(p => p.id).sort()).toEqual(['gemini', 'opencode']);
   });

   it('an unsafe preset is never launched', async () => {
      const agent = { ...fakeAgentConfig('echo-meta'), preset: 'opencode' as const };
      await expect(AcpSession.start({
         agent,
         mcp: { connectionName: 'T', reader: fakeReader([]), policy: resolveAiPolicy({ preset: 'development' }), defaultSchema: null },
         cwd: os.tmpdir(),
         onUpdate: () => undefined
      })).rejects.toMatchObject({ code: 'agent-unsafe' });
   });

   it('custom agents launch with their own arguments', () => {
      expect(launchArgs({ id: 'x', name: 'X', command: 'x', args: ['--a'], env: {} })).toEqual(['--a']);
   });

   it('custom agent has no preset', () => {
      expect(presetFor({ id: 'x', name: 'Custom', command: 'c', args: [], env: {} })).toBeUndefined();
   });

   it('claude preset disables built-in tools, user settings and other MCP servers', () => {
      const meta = presetFor({ id: 'c', name: 'Claude', command: 'claude-agent-acp', args: [], env: {}, preset: 'claude' }).newSessionMeta;
      expect(meta).toMatchObject({ claudeCode: { options: { tools: [], settingSources: [], strictMcpConfig: true, env: { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' } } } });
   });

   it('acpSession sends newSessionMeta', { timeout: 20000 }, async () => {
      const texts: string[] = [];
      // The fake agent with the claude preset: its hardening must reach session/new
      const agent = { ...fakeAgentConfig('echo-meta'), preset: 'claude' as const };
      session = await AcpSession.start({
         agent,
         mcp: { connectionName: 'T', reader: fakeReader([]), policy: resolveAiPolicy({ preset: 'development' }), defaultSchema: null },
         cwd: os.tmpdir(),
         onUpdate: u => {
            const update = u as { sessionUpdate: string; content?: { text: string } };
            if (update.sessionUpdate === 'agent_message_chunk') texts.push(update.content.text);
         }
      });
      await session.prompt('meta?');
      expect(JSON.parse(texts[0])).toMatchObject({ claudeCode: { options: { tools: [], settingSources: [] } } });
   });
});

describe('agent test launch', () => {
   it('testAgent reports the fake agent info', { timeout: 20000 }, async () => {
      const { testAgent } = await import('../../../src/main/libs/ai/acp/testAgent');
      expect(await testAgent(fakeAgentConfig('echo-meta'))).toMatchObject({ ok: true, info: { mcpHttp: true } });
   });

   it('testAgent refuses unsafe presets', async () => {
      const { testAgent } = await import('../../../src/main/libs/ai/acp/testAgent');
      expect(await testAgent({ ...fakeAgentConfig('echo-meta'), preset: 'opencode' })).toMatchObject({ ok: false, code: 'agent-unsafe' });
   });

   it('testAgent reports a missing command', async () => {
      const { testAgent } = await import('../../../src/main/libs/ai/acp/testAgent');
      expect(await testAgent({ id: 'x', name: 'X', command: 'surely-not-an-agent-xyz', args: [], env: {} })).toMatchObject({ ok: false, code: 'agent-not-found' });
   });
});
