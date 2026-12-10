import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';

import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { ShortcutRecord, shortcuts as defaultShortcuts } from '../../../src/common/shortcuts';
import { createAntaresMcpServer } from '../../../src/main/libs/ai/mcp/antaresMcpServer';
import { formatAccelerator, HelpEnvironment, ISSUES_URL } from '../../../src/main/libs/ai/mcp/help';
import { ANTARES_MCP_INSTRUCTIONS } from '../../../src/main/libs/ai/mcp/instructions';
import { fakeReader } from './fakeReader';

const linuxDefaults = () => defaultShortcuts.filter(s => s.os.includes('linux'));

const env = (shortcuts: ShortcutRecord[] = linuxDefaults(), platform: NodeJS.Platform = 'linux'): HelpEnvironment => ({
   appVersion: '1.2.3',
   platform,
   packaging: 'flatpak',
   logsPath: '/home/u/.config/antares/logs',
   shortcuts: () => shortcuts
});

async function connect (help?: HelpEnvironment, engine?: Parameters<typeof fakeReader>[1], policy = resolveAiPolicy({ preset: 'custom', dataAccess: 'structureOnly' })) {
   const server = createAntaresMcpServer({ connectionName: 'Shop', reader: fakeReader([], engine), policy, defaultSchema: null, help });
   const [ct, st] = InMemoryTransport.createLinkedPair();
   const client = new Client({ name: 't', version: '1' });
   await Promise.all([server.connect(st), client.connect(ct)]);
   return client;
}

const help = async (client: Client, args: Record<string, unknown> = {}) => {
   const r = await client.callTool({ name: 'get_app_help', arguments: args }) as { isError?: boolean; content: { text: string }[] };
   expect(r.isError).toBeFalsy();
   // The AI panel treats a non-JSON answer as a refusal
   return JSON.parse(r.content[0].text);
};

type ShortcutEntry = { action: string; keys: string[]; customized?: boolean; default?: string[] };

describe('get_app_help', () => {
   it('without topic answers the overview, with the app and the repository', async () => {
      const r = await help(await connect(env()));
      expect(r.topic).toBe('overview');
      expect(r.app).toEqual({ version: '1.2.3', platform: 'linux', packaging: 'flatpak' });
      expect(r.text.join('\n')).toContain(ISSUES_URL);
      expect(r.otherTopics).toContain('shortcuts');
   });

   it('an unknown topic answers the overview instead of an error', async () => {
      expect((await help(await connect(env()), { topic: 'nonsense' })).topic).toBe('overview');
   });

   it('lists default shortcuts with English labels and platform keys', async () => {
      const r = await help(await connect(env()), { topic: 'shortcuts' });
      const run = r.configurable.find((s: ShortcutEntry) => s.action === 'Run or reload');
      expect(run).toEqual({ action: 'Run or reload', keys: ['F5'] });
      expect(r.configurable.some((s: ShortcutEntry) => s.action === 'Select tab number 3')).toBe(true);
      expect(r.configurable.every((s: ShortcutEntry) => !s.customized)).toBe(true);
      expect(r.fixed.find((s: ShortcutEntry) => s.action === 'Find in editor').keys).toEqual(['Ctrl+F']);
   });

   it('marks the shortcuts the user changed or removed, with their defaults', async () => {
      const shortcuts = linuxDefaults()
         .filter(s => s.event !== 'toggle-console')
         .map(s => s.event === 'run-or-reload' ? { ...s, keys: ['CommandOrControl+Enter'] } : s);
      const r = await help(await connect(env(shortcuts)), { topic: 'shortcuts' });
      expect(r.configurable.find((s: ShortcutEntry) => s.action === 'Run or reload'))
         .toEqual({ action: 'Run or reload', keys: ['Ctrl+Enter'], customized: true, default: ['F5'] });
      const consoleEntry = r.configurable.find((s: ShortcutEntry) => s.action === 'Toggle console');
      expect(consoleEntry.keys).toEqual([]);
      expect(consoleEntry.customized).toBe(true);
   });

   it('an event with several default records is one entry with all its keys', async () => {
      const r = await help(await connect(env(defaultShortcuts.filter(s => s.os.includes('win32')), 'win32')), { topic: 'shortcuts' });
      const next = r.configurable.filter((s: ShortcutEntry) => s.action === 'Next tab');
      expect(next).toHaveLength(1);
      expect(next[0].keys).toEqual(['Alt+Ctrl+Right', 'Ctrl+PageDown']);
      expect(next[0].customized).toBeUndefined();
   });

   it('macOS keys', () => {
      expect(formatAccelerator('CommandOrControl+Alt+F', 'darwin')).toBe('Cmd+Option+F');
      expect(formatAccelerator('CommandOrControl+Shift+p', 'win32')).toBe('Ctrl+Shift+P');
   });

   it('features of the connection engine', async () => {
      const r = await help(await connect(env(), { client: 'sqlite', version: 'SQLite 3.45.1' } as never), { topic: 'features' });
      expect(r.engine).toBe('SQLite');
      expect(r.notSupported).toContain('Stored procedures');
      expect(r.supported).toContain('Tables');
   });

   it('support gives the logs folder', async () => {
      const r = await help(await connect(env()), { topic: 'support' });
      expect(r.logsFolder).toBe('/home/u/.config/antares/logs');
      expect(r.text.join('\n')).toContain(ISSUES_URL);
   });

   it('works without an environment (agent test run)', async () => {
      const r = await help(await connect(), { topic: 'shortcuts' });
      expect(r.configurable.length).toBeGreaterThan(0);
   });

   it('instructions point to the help tool and the issues', () => {
      expect(ANTARES_MCP_INSTRUCTIONS).toContain('get_app_help');
      expect(ANTARES_MCP_INSTRUCTIONS).toContain(ISSUES_URL);
   });
});
