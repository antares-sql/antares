import * as path from 'path';

import { AiAgentConfig } from '../../src/common/interfaces/ai';

/** One step of a fake agent turn (see fakeAgent.mjs) */
export type FakeStep =
   | { say: string }
   /** `save` keeps the JSON result for {{save.path}} references in later arguments */
   | { mcp: string; args?: Record<string, unknown>; save?: string }
   | { wait: number }
   | { askPermission: { title: string; kind: 'execute' | 'read' | 'edit' } }
   | { waitCancel: true }
   | { crash: number }
   | { stdoutGarbage: string }
   | { echoNewSessionMeta: true }
   | { sayModel: true }
   | { commands: { name: string; description?: string }[] };

export const fakeAgentScripts = {
   describe: [
      { say: 'Reading the table' },
      { mcp: 'describe_table', args: { schema: 'shop', table: 'orders' } },
      { say: 'done' }
   ],
   excluded: [{ mcp: 'describe_table', args: { schema: 'shop', table: 'users' } }],
   'native-tool': [{ askPermission: { title: 'Bash', kind: 'execute' } }],
   'antares-tool-permission': [{ askPermission: { title: 'mcp__antares__describe_table', kind: 'read' } }],
   cancel: [{ say: 'working' }, { waitCancel: true }],
   crash: [{ say: 'about to crash' }, { crash: 3 }],
   'echo-meta': [{ echoNewSessionMeta: true }],
   model: [{ sayModel: true }],
   'garbage-stdout': [{ stdoutGarbage: 'npm notice New major version available!' }, { say: 'still alive' }]
} satisfies Record<string, FakeStep[]>;

export type FakeScriptName = keyof typeof fakeAgentScripts;

/** Agent config that runs fakeAgent.mjs with Electron as Node */
export function fakeAgentConfig (script: FakeScriptName, env: Record<string, string> = {}): AiAgentConfig {
   return {
      id: 'fake',
      name: 'Fake agent',
      command: process.execPath,
      args: [path.join(__dirname, 'fakeAgent.mjs')],
      env: { ELECTRON_RUN_AS_NODE: '1', FAKE_AGENT_SCRIPT: JSON.stringify(fakeAgentScripts[script]), ...env }
   };
}
