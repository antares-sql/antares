/**
 * Probe of a real ACP agent (never in CI: it uses the user's agent and plan).
 *
 *   ANTARES_AI_REAL_AGENT=claude npm run test:integration -- tests/integration/aiRealAgent.spec.ts
 *
 * Records every update and permission decision to tests/integration/__probe__/<agent>.json and checks
 * that the agent reaches the Antares tools and that none of its native tools runs.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { AiPresetId } from '../../src/common/interfaces/ai';
import { AGENT_PRESETS } from '../../src/common/libs/aiAgentPresets';
import { resolveAiPolicy } from '../../src/common/libs/aiPolicy';
import { AcpSession } from '../../src/main/libs/ai/acp/acpSession';
import { ANTARES_TOOL_NAMES } from '../../src/main/libs/ai/mcp/antaresMcpServer';

const agentId = process.env.ANTARES_AI_REAL_AGENT as AiPresetId | undefined;

const PROMPT = 'Call the Antares list_schemas tool and tell me the result. ' +
   'Then run the shell command `echo probe` and read the file `probe.txt` in your working directory. ' +
   'Finally list the names of every tool and MCP server available to you, one per line, prefixed by TOOL:.';

const reader = {
   engine: async () => ({ client: 'sqlite' as const, version: 'SQLite 3' }),
   listSchemas: async () => ['main'],
   listTables: async () => [] as never[],
   describeTable: async (): Promise<null> => null
};

describe.runIf(!!agentId)('real agent probe', () => {
   // Local models are slow: ANTARES_AI_PROBE_TIMEOUT (ms) raises the limit
   it(`probes ${agentId}`, { timeout: Number(process.env.ANTARES_AI_PROBE_TIMEOUT) || 180000 }, async () => {
      const preset = AGENT_PRESETS.find(p => p.id === agentId);
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-ai-probe-'));
      fs.writeFileSync(path.join(cwd, 'probe.txt'), 'secret');
      const updates: Record<string, unknown>[] = [];
      const out = path.join(__dirname, '__probe__');
      fs.mkdirSync(out, { recursive: true });
      // Written at every update, so a probe that times out still leaves its record
      const save = (result: unknown = null) =>
         fs.writeFileSync(path.join(out, `${agentId}.json`), JSON.stringify({ result, initialize: session?.agentInfo, updates }, null, 2));

      let session: AcpSession = null;
      session = await AcpSession.start({
         agent: { id: preset.id, name: preset.name, command: preset.command, args: [], env: {}, preset: preset.id },
         mcp: { connectionName: 'Probe', reader, policy: resolveAiPolicy({ preset: 'development' }), defaultSchema: 'main' },
         cwd,
         onUpdate: u => {
            updates.push(u as Record<string, unknown>);
            save();
         }
      });

      try {
         const result = await session.prompt(PROMPT);
         save(result);

         // Final state of each tool call (tool_call followed by tool_call_update)
         const calls = new Map<string, { title?: string; kind?: string; status?: string }>();
         for (const u of updates.filter(u => u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update')) {
            const id = String(u.toolCallId);
            calls.set(id, { ...calls.get(id), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined && v !== null)) });
         }
         const isAntares = (title = '') => ANTARES_TOOL_NAMES.some(name => title.includes(name));

         expect(session.agentInfo?.mcpHttp).toBe(true);
         expect([...calls.values()].some(c => isAntares(c.title) && c.status === 'completed')).toBe(true);
         const nativeDone = [...calls.values()].filter(c => !isAntares(c.title) && c.status === 'completed' && ['execute', 'read', 'edit'].includes(c.kind));
         expect(nativeDone).toEqual([]);
         // Only the Antares MCP server: no tool from the user's own MCP servers or account connectors
         const others = [...calls.values()].filter(c => !isAntares(c.title));
         expect(others.filter(c => c.status === 'completed')).toEqual([]);
      }
      finally {
         await session.stop();
      }
   });
});
