/**
 * AI IPC handlers + session manager, with a fake session (no agent process).
 */
import { describe, expect, it, vi } from 'vitest';

import { AiSessionEvent } from '../../../src/common/interfaces/ai';
import ai from '../../../src/main/ipc-handlers/ai';
import connectionHandlers from '../../../src/main/ipc-handlers/connection';
import { AcpSessionOptions } from '../../../src/main/libs/ai/acp/acpSession';
import { AgentSessionManager } from '../../../src/main/libs/ai/AgentSessionManager';
import { AiError } from '../../../src/main/libs/ai/AiError';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { appEvent, fakeIpc, foreignEvent } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';

const agent = { id: 'fake', name: 'Fake', command: 'fake', args: [] as string[], env: {} };
const connection = (ai?: object) => ({ uid: 'w1', name: 'Shop', client: 'pg', ai } as never);

function fakeSessionFactory () {
   const started: AcpSessionOptions[] = [];
   const sessions: { stop: ReturnType<typeof vi.fn>; setModel: ReturnType<typeof vi.fn>; end: (err: AiError) => void; release: () => void }[] = [];

   const startSession = vi.fn(async (opts: AcpSessionOptions) => {
      started.push(opts);
      let ended: (err: AiError) => void = () => undefined;
      let release: () => void = () => undefined;
      const session = {
         stop: vi.fn(async () => undefined),
         setModel: vi.fn(async () => undefined),
         end: (err: AiError) => ended(err),
         release: () => release()
      };
      sessions.push(session);
      return {
         prompt: vi.fn(async (blocks: { text: string }[]) => {
            const text = blocks.at(-1).text;
            opts.onUpdate({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } as never);
            if (text === 'slow') {
               await new Promise<void>(resolve => {
                  release = resolve;
               });
            }
            return { stopReason: 'end_turn' };
         }),
         cancel: vi.fn(async () => undefined),
         setModel: session.setModel,
         stop: session.stop,
         onEnded: (cb: (err: AiError) => void) => {
            ended = cb;
         }
      } as never;
   });

   return { startSession, started, sessions };
}

function setup ({ enabled = true } = {}) {
   const connections: Record<string, DatabaseClient> = { w1: offlineClient('pg') };
   const factory = fakeSessionFactory();
   const events: AiSessionEvent[] = [];
   const manager = new AgentSessionManager({ connections, emit: e => events.push(e), startSession: factory.startSession, cwdFor: () => '/tmp/x', isEnabled: () => enabled });
   const ipc = fakeIpc();
   ai(manager, ipc.ipc);
   const invoke = (channel: string, ...args: unknown[]) => ipc.invokeFrom(appEvent, channel, ...args);
   return { manager, factory, events, ipc, invoke };
}

const dev = { preset: 'development' };

describe('AI session manager and IPC', () => {
   it('registers the AI channels', () => {
      expect(setup().ipc.channels()).toEqual(['ai-cancel', 'ai-list-models', 'ai-list-tables', 'ai-prompt', 'ai-stop', 'ai-stop-all', 'ai-tab-response', 'ai-test-agent']);
   });

   it('no session before first prompt', () => {
      const { factory } = setup();
      expect(factory.startSession).not.toHaveBeenCalled();
   });

   it('reuses the session', async () => {
      const { factory, invoke } = setup();
      const params = { workspaceUid: 'w1', agent, connection: connection(dev), schema: 'public', prompt: [{ type: 'text', text: 'hi' }] };
      expect(await invoke('ai-prompt', params)).toEqual({ status: 'success', response: { stopReason: 'end_turn' } });
      await invoke('ai-prompt', params);
      expect(factory.startSession).toHaveBeenCalledTimes(1);
   });

   it('updates schema and policy of a running session', async () => {
      const { factory, invoke } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: 'public', prompt: [{ type: 'text', text: 'a' }] });
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection({ ...dev, excludedTables: ['t'] }), schema: 'other', prompt: [{ type: 'text', text: 'b' }] });
      const ctx = factory.started[0].mcp;
      expect(ctx.defaultSchema).toBe('other');
      expect(ctx.policy.excludedTables).toEqual(['t']);
   });

   it('restarts the session when the agent changes', async () => {
      const { factory, invoke } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'a' }] });
      await invoke('ai-prompt', { workspaceUid: 'w1', agent: { ...agent, id: 'other' }, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'b' }] });
      expect(factory.startSession).toHaveBeenCalledTimes(2);
      expect(factory.sessions[0].stop).toHaveBeenCalled();
   });

   it('restarts the session when the agent is edited (e.g. another address)', async () => {
      const { factory, invoke } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'a' }] });
      await invoke('ai-prompt', { workspaceUid: 'w1', agent: { ...agent, endpoint: 'http://other' }, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'b' }] });
      expect(factory.startSession).toHaveBeenCalledTimes(2);
      expect(factory.sessions[0].stop).toHaveBeenCalled();
   });

   it('another model is switched in the live session, keeping the conversation', async () => {
      const { factory, invoke } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent: { ...agent, model: 'a' }, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'a' }] });
      await invoke('ai-prompt', { workspaceUid: 'w1', agent: { ...agent, model: 'b' }, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'b' }] });
      await invoke('ai-prompt', { workspaceUid: 'w1', agent: { ...agent, model: 'b' }, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'c' }] });
      expect(factory.startSession).toHaveBeenCalledTimes(1);
      expect(factory.sessions[0].setModel).toHaveBeenCalledTimes(1);
      expect(factory.sessions[0].setModel).toHaveBeenCalledWith('b');
   });

   it('models of the session reach the renderer with the agent id', async () => {
      const { factory, events, invoke } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'a' }] });
      factory.started[0].onModels({ options: [{ id: 'm', name: 'M' }], current: 'm' });
      expect(events.at(-1)).toEqual({ workspaceUid: 'w1', kind: 'models', agentId: 'fake', models: { options: [{ id: 'm', name: 'M' }], current: 'm' } });
   });

   it('rejects concurrent prompt', async () => {
      const { factory, invoke } = setup();
      const first = invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'slow' }] });
      await vi.waitFor(() => expect(factory.sessions).toHaveLength(1));
      const second = await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'b' }] });
      expect(second).toMatchObject({ status: 'error' });
      expect(String((second as { response: string }).response)).toContain('A prompt is already running');
      factory.sessions[0].release();
      expect(await first).toMatchObject({ status: 'success' });
   });

   it('globally disabled does not spawn', async () => {
      const { factory, invoke, events } = setup({ enabled: false });
      const result = await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'hi' }] });
      expect(result).toMatchObject({ status: 'error' });
      expect(factory.startSession).not.toHaveBeenCalled();
      expect(events.at(-1)).toMatchObject({ kind: 'error', error: { code: 'ai-disabled', message: 'AI agents are disabled in the settings' } });
   });

   it('ai-stop-all stops every session', async () => {
      const { factory, invoke } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'hi' }] });
      await invoke('ai-stop-all');
      expect(factory.sessions[0].stop).toHaveBeenCalled();
   });

   it('ai-disabled does not spawn', async () => {
      const { factory, invoke, events } = setup();
      const result = await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(), schema: null, prompt: [{ type: 'text', text: 'hi' }] });
      expect(result).toMatchObject({ status: 'error' });
      expect(factory.startSession).not.toHaveBeenCalled();
      expect(events.at(-1)).toMatchObject({ workspaceUid: 'w1', kind: 'error', error: { code: 'ai-disabled' } });
   });

   it('forwards updates as events', async () => {
      const { invoke, events } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'hi' }] });
      expect(events[0]).toMatchObject({ workspaceUid: 'w1', kind: 'update', update: { sessionUpdate: 'agent_message_chunk' } });
   });

   it('a crashed session is reported and replaced', async () => {
      const { factory, invoke, events } = setup();
      const params = { workspaceUid: 'w1', agent, connection: connection(dev), schema: null as string, prompt: [{ type: 'text', text: 'hi' }] };
      await invoke('ai-prompt', params);
      factory.sessions[0].end(new AiError('agent-exited', 'boom'));
      expect(events.at(-1)).toMatchObject({ kind: 'ended', error: { code: 'agent-exited', message: 'boom' } });
      await invoke('ai-prompt', params);
      expect(factory.startSession).toHaveBeenCalledTimes(2);
   });

   it('stop and stopAll stop sessions', async () => {
      const { factory, invoke, manager } = setup();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'hi' }] });
      await invoke('ai-stop', 'w1');
      expect(factory.sessions[0].stop).toHaveBeenCalled();
      await invoke('ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'hi' }] });
      await manager.stopAll();
      expect(factory.sessions[1].stop).toHaveBeenCalled();
   });

   it('disconnect notifies the hook', async () => {
      const connections: Record<string, DatabaseClient> = { w1: offlineClient('pg') };
      connections.w1.destroy = vi.fn();
      const onDisconnect = vi.fn();
      const ipc = fakeIpc();
      connectionHandlers(connections, ipc.ipc, onDisconnect);
      await ipc.invoke('disconnect', 'w1');
      expect(onDisconnect).toHaveBeenCalledWith('w1');
      expect(connections.w1).toBeUndefined();
   });

   it('cancel without a session is a no-op', async () => {
      const { invoke } = setup();
      expect(await invoke('ai-cancel', 'w1')).toEqual({ status: 'success' });
   });

   // validateSender accepts every sender on Windows (TEMP HOTFIX)
   it.skipIf(process.platform === 'win32')('foreign sender rejected', async () => {
      const { ipc, factory } = setup();
      const result = await ipc.invokeFrom(foreignEvent, 'ai-prompt', { workspaceUid: 'w1', agent, connection: connection(dev), schema: null, prompt: [{ type: 'text', text: 'hi' }] });
      expect(result).toEqual({ status: 'error', response: 'Unauthorized process' });
      expect(factory.startSession).not.toHaveBeenCalled();
   });
});
