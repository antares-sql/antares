/**
 * ACP session against the scripted fake agent (a real child process speaking ACP on stdio,
 * calling the Antares MCP server over HTTP).
 */
import * as http from 'http';
import * as os from 'os';
import { afterEach, describe, expect, it } from 'vitest';

import { resolveAiPolicy } from '../../../src/common/libs/aiPolicy';
import { AcpSession, AcpSessionOptions } from '../../../src/main/libs/ai/acp/acpSession';
import { AiError } from '../../../src/main/libs/ai/AiError';
import { fakeAgentConfig, FakeScriptName } from '../../helpers/fakeAgentScripts';
import { fakeReader } from './fakeReader';

const reader = fakeReader([
   {
      schema: 'shop',
      name: 'orders',
      type: 'table',
      comment: '',
      columns: [{ name: 'user_id', type: 'INT', nullable: false, default: null, key: '', comment: '' }],
      indexes: [],
      foreignKeys: [{ name: 'fk_user', columns: ['user_id'], refSchema: 'shop', refTable: 'users', refColumns: ['id'] }],
      ddl: null
   },
   { schema: 'shop', name: 'users', type: 'table', comment: '', columns: [], indexes: [], foreignKeys: [], ddl: null }
]);

let session: AcpSession | null = null;

afterEach(async () => {
   await session?.stop();
   session = null;
});

async function start (script: FakeScriptName, env: Record<string, string> = {}, extra: Partial<AcpSessionOptions> = {}) {
   const updates: Record<string, unknown>[] = [];
   const options: AcpSessionOptions = {
      agent: fakeAgentConfig(script, env),
      mcp: { connectionName: 'Shop', reader, policy: resolveAiPolicy({ preset: 'development' }), defaultSchema: 'shop' },
      cwd: os.tmpdir(),
      onUpdate: update => updates.push(update as Record<string, unknown>),
      ...extra
   };
   session = await AcpSession.start(options);
   return { session, updates };
}

const startError = async (script: FakeScriptName, env: Record<string, string> = {}, extra: Partial<AcpSessionOptions> = {}) => {
   try {
      await start(script, env, extra);
   }
   catch (err) {
      return err as AiError;
   }
   throw new Error('start did not fail');
};

const texts = (updates: Record<string, unknown>[]) => updates
   .filter(u => u.sessionUpdate === 'agent_message_chunk')
   .map(u => (u.content as { text: string }).text);

const isAlive = (pid: number) => {
   try {
      process.kill(pid, 0);
      return true;
   }
   catch (_) {
      return false;
   }
};

const waitUntil = async (cond: () => boolean, ms = 5000) => {
   const end = Date.now() + ms;
   while (!cond() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50));
   return cond();
};

const postStatus = (url: string) => new Promise<number>((resolve, reject) => {
   const req = http.request(url, { method: 'POST' }, res => {
      res.resume();
      resolve(res.statusCode);
   });
   req.on('error', reject);
   req.end('{}');
});

describe('ACP session', { timeout: 20000 }, () => {
   it('describe script returns structure', async () => {
      const { session, updates } = await start('describe');
      const { stopReason } = await session.prompt('describe orders');
      expect(stopReason).toBe('end_turn');
      const done = updates.find(u => u.sessionUpdate === 'tool_call_update') as { content: { content: { text: string } }[] };
      expect(done.content[0].content.text).toContain('"refTable": "users"');
      expect(texts(updates)).toEqual(['Reading the table', 'done']);
   });

   it('applies the policy to the agent', async () => {
      const { session, updates } = await start('excluded', {}, {
         mcp: { connectionName: 'Shop', reader, policy: resolveAiPolicy({ preset: 'development', excludedTables: ['users'] }), defaultSchema: 'shop' }
      });
      await session.prompt('describe users');
      const done = updates.find(u => u.sessionUpdate === 'tool_call_update') as { content: { content: { text: string } }[] };
      expect(done.content[0].content.text).toBe('Table `shop.users` not found. Use search_tables to list available tables.');
   });

   it('native tool is denied', async () => {
      const { session, updates } = await start('native-tool');
      await session.prompt('run a shell');
      expect(texts(updates)).toEqual(['permission:reject']);
   });

   it('antares tool permission granted', async () => {
      const { session, updates } = await start('antares-tool-permission');
      await session.prompt('describe');
      expect(texts(updates)).toEqual(['permission:allow']);
   });

   it('cancel ends the turn', async () => {
      const { session, updates } = await start('cancel');
      const turn = session.prompt('long work');
      await waitUntil(() => texts(updates).includes('working'));
      await session.cancel();
      expect((await turn).stopReason).toBe('cancelled');
   });

   it('crash reports agent-exited', async () => {
      const { session } = await start('crash');
      const ended = new Promise<AiError>(resolve => session.onEnded(err => resolve(err)));
      await expect(session.prompt('crash')).rejects.toMatchObject({ code: 'agent-exited' });
      const err = await ended;
      expect(err.code).toBe('agent-exited');
      expect(err.message).toContain('fake agent crashing');
   });

   it('tolerates garbage lines on stdout', async () => {
      const { session, updates } = await start('garbage-stdout');
      expect((await session.prompt('go')).stopReason).toBe('end_turn');
      expect(texts(updates)).toEqual(['still alive']);
   });

   it('hang-init times out and kills the agent', async () => {
      const err = await startError('describe', { FAKE_AGENT_HANG_INIT: '1' }, { initTimeoutMs: 500 });
      expect(err.code).toBe('agent-init-timeout');
      expect(await waitUntil(() => !isAlive(err.pid))).toBe(true);
   });

   it('no http capability', async () => {
      const err = await startError('describe', { FAKE_AGENT_NO_HTTP: '1' });
      expect(err.code).toBe('mcp-http-unsupported');
      expect(await waitUntil(() => !isAlive(err.pid))).toBe(true);
   });

   it('does not start agents inside the Snap', async () => {
      process.env.SNAP = '/snap/antares/1';
      try {
         const err = await startError('describe');
         expect(err.code).toBe('agent-snap');
         expect(err.pid).toBeUndefined();
      }
      finally {
         delete process.env.SNAP;
      }
   });

   it('auth required', async () => {
      const err = await startError('describe', { FAKE_AGENT_AUTH: '1' });
      expect(err.code).toBe('agent-auth-required');
   });

   it('missing agent command', async () => {
      const err = await startError('describe', {}, {
         agent: { id: 'x', name: 'X', command: 'surely-not-an-agent-xyz', args: [], env: {} }
      });
      expect(err.code).toBe('agent-not-found');
   });

   it('reports the models the agent offers and switches them', async () => {
      const reported: unknown[] = [];
      const { session, updates } = await start('model', { FAKE_AGENT_MODELS: '1' }, { onModels: m => reported.push(m) });
      expect(session.models).toEqual({ options: [{ id: 'fast', name: 'Fast' }, { id: 'smart', name: 'Smart', description: 'Slower' }], current: 'fast' });
      await session.setModel('smart');
      await session.prompt('which model?');
      expect(texts(updates)).toEqual(['model:smart']);
      expect(reported.at(-1)).toMatchObject({ current: 'smart' });
      await session.setModel('unknown');
      expect(session.models.current).toBe('smart');
   });

   it('starts with the model last chosen for the agent', async () => {
      const options = { agent: { ...fakeAgentConfig('model', { FAKE_AGENT_MODELS: '1' }), model: 'smart' } };
      const { session, updates } = await start('model', {}, options);
      await session.prompt('which model?');
      expect(texts(updates)).toEqual(['model:smart']);
   });

   it('an agent without models has none', async () => {
      const { session } = await start('model');
      expect(session.models).toBeNull();
      await session.setModel('smart');
      expect(session.models).toBeNull();
   });

   it('stop is idempotent and closes the MCP host', async () => {
      const { session } = await start('describe');
      const url = session.mcpUrl;
      expect(await postStatus(url)).toBe(401);
      await session.stop();
      await session.stop();
      await expect(postStatus(url)).rejects.toThrow();
      expect(await waitUntil(() => !isAlive(session.pid))).toBe(true);
   });
});
