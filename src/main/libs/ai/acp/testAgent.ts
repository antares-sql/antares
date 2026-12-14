import { AiAgentConfig, AiErrorCode } from 'common/interfaces/ai';
import { resolveAiPolicy } from 'common/libs/aiPolicy';
import * as fs from 'fs';
import * as path from 'path';

import { AiError } from '../AiError';
import { startAgentSession } from '../startAgentSession';
import { AgentInfo } from './acpSession';
import { agentTmpRoot } from './flatpakHost';

export type AgentTestResult = { ok: true; info: AgentInfo } | { ok: false; code: AiErrorCode; message: string };

const emptyReader = {
   engine: async () => ({ client: 'sqlite' as const, version: '' }),
   listSchemas: async (): Promise<string[]> => [],
   listTables: async (): Promise<never[]> => [],
   describeTable: async (): Promise<null> => null
};

/**
 * Starts an agent the way a chat would (initialize + session/new with the Antares MCP server), reads what it
 * declares and stops it. No prompt is sent, so it costs nothing on the user's plan.
 */
export async function testAgent (agent: AiAgentConfig, initTimeoutMs = 30000): Promise<AgentTestResult> {
   const cwd = path.join(agentTmpRoot(), 'test');
   fs.mkdirSync(cwd, { recursive: true });
   try {
      const session = await startAgentSession({
         agent,
         mcp: { connectionName: 'Test', reader: emptyReader, policy: resolveAiPolicy({ preset: 'custom', dataAccess: 'structureOnly' }), defaultSchema: null },
         cwd,
         onUpdate: () => undefined,
         initTimeoutMs
      });
      const info = session.agentInfo;
      await session.stop();
      return { ok: true, info };
   }
   catch (err) {
      return err instanceof AiError
         ? { ok: false, code: err.code, message: err.message }
         : { ok: false, code: 'agent-protocol', message: String((err as Error)?.message ?? err) };
   }
}
