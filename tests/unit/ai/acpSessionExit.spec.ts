/**
 * When an agent dies, the end of its stdout (which closes the ACP connection) and its exit event come in any order,
 * also far apart on a busy computer. Both orders are forced here by delaying one of the two.
 */
import * as os from 'os';
import { PassThrough } from 'stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { AcpSession } from '../../../src/main/libs/ai/acp/acpSession';
import { AiError } from '../../../src/main/libs/ai/AiError';
import { fakeAgentConfig } from '../../helpers/fakeAgentScripts';
import { fakeReader } from './fakeReader';

const DELAY = 400;
const delays = vi.hoisted(() => ({ exit: 0, stdoutEnd: 0, closeStdout: false }));
/** Events of the last agent started, in order */
const last = vi.hoisted(() => ({ order: [] as string[] }));

vi.mock('../../../src/main/libs/ai/acp/agentProcess', async importOriginal => {
   const original = await importOriginal<typeof import('../../../src/main/libs/ai/acp/agentProcess')>();
   return {
      ...original,
      spawnAgent: (...args: Parameters<typeof original.spawnAgent>) => {
         const proc = original.spawnAgent(...args);
         const order: string[] = [];
         last.order = order;
         const stdout = new PassThrough();
         proc.stdout.on('data', chunk => stdout.write(chunk));
         proc.stdout.on('end', () => setTimeout(() => {
            order.push('stdout');
            stdout.end();
         }, delays.stdoutEnd));
         if (delays.closeStdout) stdout.end();
         proc.onExit(() => setTimeout(() => order.push('exit'), delays.exit));
         return {
            ...proc,
            stdout,
            onExit: (cb: Parameters<typeof proc.onExit>[0]) => proc.onExit((code, signal) => setTimeout(() => cb(code, signal), delays.exit))
         };
      }
   };
});

let session: AcpSession | null = null;

afterEach(async () => {
   await session?.stop();
   session = null;
});

const start = async (agent = fakeAgentConfig('crash')) => {
   session = await AcpSession.start({
      agent,
      mcp: { connectionName: 'Shop', reader: fakeReader([]), policy: resolveAiPolicy({ preset: 'development' }), defaultSchema: 'shop' },
      cwd: os.tmpdir(),
      onUpdate: () => undefined
   });
   return session;
};

/** An agent that only runs an inline script */
const scriptAgent = (script: string) => ({ ...fakeAgentConfig('crash'), args: ['-e', script] });

describe.each([
   { first: 'stdout', exit: DELAY, stdoutEnd: 0 },
   { first: 'exit', exit: 0, stdoutEnd: DELAY }
])('agent crash, $first first', { timeout: 20000 }, ({ first, exit, stdoutEnd }) => {
   beforeEach(() => {
      Object.assign(delays, { exit, stdoutEnd });
   });

   it('during a prompt', async () => {
      const session = await start();
      const ended = new Promise<AiError>(resolve => session.onEnded(resolve));
      await expect(session.prompt('crash')).rejects.toMatchObject({ code: 'agent-exited', message: expect.stringContaining('fake agent crashing') });
      expect((await ended).code).toBe('agent-exited');
      expect(last.order[0]).toBe(first);
   });

   it('during the start', async () => {
      const agent = scriptAgent('process.stderr.write("bad config\\n"); process.exitCode = 3');
      await expect(start(agent)).rejects.toMatchObject({ code: 'agent-exited', message: expect.stringContaining('bad config') });
      expect(last.order[0]).toBe(first);
   });

   it('while switching the model', async () => {
      const session = await start(fakeAgentConfig('crash', { FAKE_AGENT_MODELS: '1' }));
      process.kill(session.pid);
      await expect(session.setModel('smart')).rejects.toMatchObject({ code: 'agent-exited' });
      expect(last.order[0]).toBe(first);
   });
});

describe('connection closed without an exit', { timeout: 20000 }, () => {
   beforeEach(() => {
      Object.assign(delays, { exit: 0, stdoutEnd: 0, closeStdout: false });
   });

   it('an agent that only closes its stdout is a protocol error', async () => {
      delays.closeStdout = true;
      const agent = scriptAgent('setInterval(() => {}, 1000)');
      await expect(start(agent)).rejects.toMatchObject({ code: 'agent-protocol' });
   });

   it('stopping the session ends the prompt without waiting', async () => {
      const session = await start(fakeAgentConfig('cancel'));
      const turn = session.prompt('long work').catch(err => err);
      const before = Date.now();
      await Promise.all([session.stop(), turn.then(() => expect(Date.now() - before).toBeLessThan(1000))]);
      expect((await turn).code).toBe('agent-protocol');
   });
});
