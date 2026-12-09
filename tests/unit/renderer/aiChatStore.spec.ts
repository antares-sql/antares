import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiSessionEvent } from '../../../src/common/interfaces/ai';
import { useAiChatStore } from '../../../src/renderer/stores/aiChat';

const deps = vi.hoisted(() => {
   const listeners: ((e: unknown) => void)[] = [];
   return {
      listeners,
      emit: (e: unknown) => listeners.forEach(l => l(e)),
      resolvePrompt: null as null | ((r: unknown) => void),
      chatDeps: {
         prompt: vi.fn(),
         cancel: vi.fn(async () => ({ status: 'success' })),
         stop: vi.fn(async () => ({ status: 'success' })),
         onEvent: vi.fn((cb: (e: unknown) => void): (() => void) => {
            listeners.push(cb);
            return () => undefined;
         }),
         workspaceContext: vi.fn(() => ({
            connection: { uid: 'w1', name: 'Shop', client: 'pg', ai: { preset: 'development' } },
            engine: 'pg',
            version: 'PostgreSQL 16',
            schema: 'public',
            tab: { uid: 't1', name: 'Query #1', content: 'SELECT 1' }
         })),
         agent: vi.fn(() => ({ id: 'a', name: 'Agent', command: 'x', args: [], env: {} })),
         announce: vi.fn()
      }
   };
});

vi.mock('@/libs/ai/chatDeps', () => ({ chatDeps: deps.chatDeps }));

const update = (uid: string, text: string): AiSessionEvent =>
   ({ workspaceUid: uid, kind: 'update', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } });

beforeEach(() => {
   setActivePinia(createPinia());
   vi.clearAllMocks();
   deps.chatDeps.agent.mockReturnValue({ id: 'a', name: 'Agent', command: 'x', args: [], env: {} });
   deps.listeners.length = 0;
   deps.chatDeps.prompt.mockImplementation(() => new Promise(resolve => {
      deps.resolvePrompt = resolve;
   }));
});

describe('AI chat store', () => {
   it('send adds user item and sets busy', async () => {
      const store = useAiChatStore();
      store.send('w1', 'hello');
      expect(store.chat('w1').busy).toBe(true);
      expect(store.chat('w1').items[0]).toMatchObject({ kind: 'user', text: 'hello', chips: ['connection', 'schema', 'tab'] });
      const params = deps.chatDeps.prompt.mock.calls[0][0];
      expect(params).toMatchObject({ workspaceUid: 'w1', schema: 'public', agent: { id: 'a' } });
      expect(params.prompt.at(-1)).toEqual({ type: 'text', text: 'hello' });
      expect(params.prompt[1]).toMatchObject({ type: 'resource', text: 'SELECT 1' });
   });

   it('removed chip is not sent', () => {
      const store = useAiChatStore();
      store.toggleChip('w1', 'tab');
      store.send('w1', 'hello');
      expect(deps.chatDeps.prompt.mock.calls[0][0].prompt.some((b: { type: string }) => b.type === 'resource')).toBe(false);
   });

   it('does nothing without an agent or while busy', () => {
      const store = useAiChatStore();
      deps.chatDeps.agent.mockReturnValueOnce(null);
      store.send('w1', 'hello');
      expect(deps.chatDeps.prompt).not.toHaveBeenCalled();
      store.send('w1', 'one');
      store.send('w1', 'two');
      expect(deps.chatDeps.prompt).toHaveBeenCalledTimes(1);
   });

   it('events reach the right workspace', () => {
      const store = useAiChatStore();
      store.send('w1', 'hello');
      deps.emit(update('w1', 'answer'));
      deps.emit(update('w2', 'other'));
      expect(store.chat('w1').items[1]).toMatchObject({ kind: 'agent', text: 'answer' });
      expect(store.chat('w1').items).toHaveLength(2);
      expect(store.chat('w2').items).toEqual([expect.objectContaining({ kind: 'agent', text: 'other' })]);
   });

   it('end of turn closes it and announces the answer once', async () => {
      const store = useAiChatStore();
      const sending = store.send('w1', 'hello');
      deps.emit(update('w1', 'The answer'));
      deps.emit(update('w1', ' is 42'));
      expect(deps.chatDeps.announce).not.toHaveBeenCalled();
      deps.resolvePrompt({ status: 'success', response: { stopReason: 'end_turn' } });
      await sending;
      expect(store.chat('w1').busy).toBe(false);
      expect(deps.chatDeps.announce).toHaveBeenCalledTimes(1);
      expect(deps.chatDeps.announce).toHaveBeenCalledWith('The answer is 42');
   });

   it('ended event closes the turn', () => {
      const store = useAiChatStore();
      store.send('w1', 'hello');
      deps.emit({ workspaceUid: 'w1', kind: 'ended', error: { code: 'agent-exited', message: 'gone' } });
      expect(store.chat('w1').busy).toBe(false);
      expect(store.chat('w1').items.at(-1)).toMatchObject({ kind: 'error', code: 'agent-exited' });
   });

   it('stop calls cancel', async () => {
      const store = useAiChatStore();
      store.send('w1', 'hello');
      await store.stop('w1');
      expect(deps.chatDeps.cancel).toHaveBeenCalledWith('w1');
   });

   it('failed prompt without an event shows the error and clears busy', async () => {
      const store = useAiChatStore();
      const sending = store.send('w1', 'hello');
      deps.resolvePrompt({ status: 'error', response: 'Error: No handler registered' });
      await sending;
      expect(store.chat('w1').busy).toBe(false);
      expect(store.chat('w1').items.at(-1)).toMatchObject({ kind: 'error', message: 'Error: No handler registered' });
   });

   it('schema change adds a context notice', () => {
      const store = useAiChatStore();
      store.noteSchema('w1', 'public');
      store.send('w1', 'hello');
      store.noteSchema('w1', 'analytics');
      expect(store.chat('w1').items.at(-1)).toMatchObject({ kind: 'notice', code: 'context-changed', text: 'analytics' });
   });

   it('restart stops the session and keeps the items', async () => {
      const store = useAiChatStore();
      store.send('w1', 'hello');
      await store.restart('w1');
      expect(deps.chatDeps.stop).toHaveBeenCalledWith('w1');
      expect(store.chat('w1').busy).toBe(false);
      expect(store.chat('w1').items).toHaveLength(1);
   });

   it('an access request waits for the answer', async () => {
      const store = useAiChatStore();
      const answer = store.requestAccess('w1', { tabUid: 't1', tabName: 'Query #1', reason: 'r' });
      const id = store.chat('w1').items[0].id;
      store.answerAccess('w1', id, true);
      expect(await answer).toBe(true);
      expect(store.chat('w1').items[0]).toMatchObject({ kind: 'access', status: 'granted' });
   });

   it('an access request can be denied only once', async () => {
      const store = useAiChatStore();
      const answer = store.requestAccess('w1', { tabUid: 't1', tabName: 'Query #1', reason: 'r' });
      const id = store.chat('w1').items[0].id;
      store.answerAccess('w1', id, false);
      store.answerAccess('w1', id, true);
      expect(await answer).toBe(false);
      expect(store.chat('w1').items[0]).toMatchObject({ status: 'denied' });
   });

   it('tabs the agent works on are tracked during the turn only', async () => {
      const store = useAiChatStore();
      store.markWorking('w1', 't1');
      expect(store.isWorking('w1', 't1')).toBe(false);
      const sending = store.send('w1', 'hello');
      store.markWorking('w1', 't1');
      expect(store.isWorking('w1', 't1')).toBe(true);
      deps.resolvePrompt({ status: 'success', response: { stopReason: 'end_turn' } });
      await sending;
      expect(store.isWorking('w1', 't1')).toBe(false);
   });

   it('mentioned tables are sent once and then cleared', () => {
      const store = useAiChatStore();
      store.addMention('w1', 'shop.orders');
      store.addMention('w1', 'shop.orders');
      store.addMention('w1', 'crm.users');
      store.removeMention('w1', 'crm.users');
      expect(store.mentionsOf('w1')).toEqual(['shop.orders']);
      store.send('w1', 'hello');
      const prompt = deps.chatDeps.prompt.mock.calls[0][0].prompt;
      expect(JSON.stringify(prompt)).toContain('shop.orders');
      expect(store.mentionsOf('w1')).toEqual([]);
   });

   it('switching agent sends the earlier chat as context', async () => {
      const store = useAiChatStore();
      const first = store.send('w1', 'Which tables?');
      deps.emit(update('w1', 'orders and users'));
      deps.resolvePrompt({ status: 'success', response: { stopReason: 'end_turn' } });
      await first;
      expect(JSON.stringify(deps.chatDeps.prompt.mock.calls[0][0].prompt)).not.toContain('Earlier in this chat');

      deps.chatDeps.agent.mockReturnValue({ id: 'b', name: 'Other', command: 'y', args: [], env: {} });
      store.send('w1', 'And their sizes?');
      const prompt = JSON.stringify(deps.chatDeps.prompt.mock.calls[1][0].prompt);
      expect(prompt).toContain('Earlier in this chat');
      expect(prompt).toContain('User: Which tables?');
      expect(prompt).toContain('Agent: orders and users');
      expect(prompt).not.toContain('User: And their sizes?');
   });

   it('the same agent does not get the chat again', async () => {
      const store = useAiChatStore();
      const first = store.send('w1', 'one');
      deps.resolvePrompt({ status: 'success', response: { stopReason: 'end_turn' } });
      await first;
      store.send('w1', 'two');
      expect(JSON.stringify(deps.chatDeps.prompt.mock.calls[1][0].prompt)).not.toContain('Earlier in this chat');
   });

   it('a new session after the agent ended gets the chat again', async () => {
      const store = useAiChatStore();
      const first = store.send('w1', 'one');
      deps.resolvePrompt({ status: 'success', response: { stopReason: 'end_turn' } });
      await first;
      deps.emit({ workspaceUid: 'w1', kind: 'ended', error: { code: 'agent-exited', message: 'gone' } });
      store.send('w1', 'two');
      expect(JSON.stringify(deps.chatDeps.prompt.mock.calls[1][0].prompt)).toContain('User: one');
   });

   it('models of an agent are kept by agent id and leave the chat alone', () => {
      const store = useAiChatStore();
      store.send('w1', 'hello');
      const before = store.chat('w1');
      deps.emit({ workspaceUid: 'w1', kind: 'models', agentId: 'a1', models: { options: [{ id: 'm', name: 'M' }], current: 'm' } });
      expect(store.modelsOf('a1')).toEqual({ options: [{ id: 'm', name: 'M' }], current: 'm' });
      expect(store.chat('w1')).toBe(before);
      expect(store.modelsOf('other')).toBeNull();
   });

   it('clear empties the chat', () => {
      const store = useAiChatStore();
      store.send('w1', 'hello');
      store.clear('w1');
      expect(store.chat('w1').items).toEqual([]);
      expect(deps.chatDeps.stop).toHaveBeenCalledWith('w1');
   });
});
