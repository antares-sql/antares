import { describe, expect, it } from 'vitest';

import { AiSessionEvent } from '../../../src/common/interfaces/ai';
import { parseAntaresToolName } from '../../../src/common/libs/aiToolNames';
import { AiChatState, applyEvent, emptyChat, endTurn, startTurn } from '../../../src/renderer/libs/ai/chatModel';

const upd = (update: Record<string, unknown>): AiSessionEvent => ({ workspaceUid: 'w', kind: 'update', update });
const chunk = (text: string) => upd({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
const thought = (text: string) => upd({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text } });

const run = (state: AiChatState, ...events: AiSessionEvent[]) => events.reduce(applyEvent, state);
const started = () => startTurn(emptyChat(), { text: 'hi', chips: [] });

describe('AI chat model', () => {
   it('starts a turn with the user item', () => {
      const state = started();
      expect(state.busy).toBe(true);
      expect(state.items).toEqual([{ kind: 'user', id: expect.any(String), text: 'hi', chips: [] }]);
   });

   it('merges consecutive chunks', () => {
      const state = run(started(), chunk('Hel'), chunk('lo '), chunk('world'));
      expect(state.items).toHaveLength(2);
      expect(state.items[1]).toMatchObject({ kind: 'agent', text: 'Hello world', done: false });
   });

   it('stamps the author on the agent messages, not on thoughts', () => {
      const author = { icon: 'brand:claude', model: 'Opus' };
      const state = run({ ...started(), author }, thought('mm'), chunk('Hi'), chunk(' there'));
      expect(state.items[1]).not.toHaveProperty('author');
      expect(state.items[2]).toMatchObject({ kind: 'agent', text: 'Hi there', author });
   });

   it('does not mutate the previous state', () => {
      const before = started();
      run(before, chunk('x'));
      expect(before.items).toHaveLength(1);
   });

   it('new message after a tool call starts a new item', () => {
      const state = run(started(),
         chunk('a'),
         upd({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'mcp__antares__list_schemas', kind: 'read', status: 'pending' }),
         chunk('b'));
      expect(state.items.map(i => i.kind)).toEqual(['user', 'agent', 'tool', 'agent']);
   });

   it('thought chunks go to a thought item', () => {
      const state = run(started(), thought('let me '), thought('think'), chunk('ok'));
      expect(state.items[1]).toMatchObject({ kind: 'thought', text: 'let me think', done: true });
      expect(state.items[2]).toMatchObject({ kind: 'agent', text: 'ok' });
   });

   it('tool_call then tool_call_update completes it with text output', () => {
      const state = run(started(),
         upd({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'mcp__antares__describe_table', kind: 'read', status: 'in_progress' }),
         upd({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: '{"name":"orders"}' } }] }));
      expect(state.items[1]).toEqual({
         kind: 'tool',
         id: expect.any(String),
         callId: 't1',
         title: 'mcp__antares__describe_table',
         toolKind: 'read',
         status: 'completed',
         output: '{"name":"orders"}',
         antaresTool: 'describe_table'
      });
   });

   it('a tool call id reused in a later turn is a new call', () => {
      const call = upd({ sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'mcp__antares__list_tabs', kind: 'read', status: 'completed' });
      let state = run(started(), call);
      state = endTurn(state, 'end_turn');
      state = run(startTurn(state, { text: 'again', chips: [] }), call);
      expect(state.items.filter(i => i.kind === 'tool')).toHaveLength(2);
   });

   it('update for an unknown tool call creates it', () => {
      const state = run(started(), upd({ sessionUpdate: 'tool_call_update', toolCallId: 'x', status: 'failed', title: 'Bash' }));
      expect(state.items[1]).toMatchObject({ kind: 'tool', callId: 'x', status: 'failed', title: 'Bash', antaresTool: null });
   });

   it('plan replaces previous plan', () => {
      const entries = (status: string) => [{ content: 'Read tables', priority: 'medium', status }];
      const state = run(started(),
         upd({ sessionUpdate: 'plan', entries: entries('pending') }),
         upd({ sessionUpdate: 'plan', entries: entries('completed') }));
      const plans = state.items.filter(i => i.kind === 'plan');
      expect(plans).toHaveLength(1);
      expect(plans[0]).toMatchObject({ entries: [{ content: 'Read tables', status: 'completed' }] });
   });

   it('error event appends error and clears busy', () => {
      const state = run(started(), { workspaceUid: 'w', kind: 'error', error: { code: 'agent-not-found', message: 'not found' } });
      expect(state.busy).toBe(false);
      expect(state.items.at(-1)).toMatchObject({ kind: 'error', code: 'agent-not-found', message: 'not found' });
   });

   it('ended event closes the turn', () => {
      const state = run(started(), chunk('partial'), { workspaceUid: 'w', kind: 'ended', error: { code: 'agent-exited', message: 'gone' } });
      expect(state.busy).toBe(false);
      expect(state.items[1]).toMatchObject({ kind: 'agent', done: true });
      expect(state.items.at(-1)).toMatchObject({ kind: 'error', code: 'agent-exited' });
   });

   it('endTurn marks agent item done', () => {
      const state = endTurn(run(started(), chunk('answer')), 'end_turn');
      expect(state.busy).toBe(false);
      expect(state.items[1]).toMatchObject({ kind: 'agent', done: true });
      expect(state.items).toHaveLength(2);
   });

   it('endTurn adds cancelled notice', () => {
      const state = endTurn(run(started(), chunk('a')), 'cancelled');
      expect(state.items.at(-1)).toMatchObject({ kind: 'notice', code: 'cancelled' });
   });

   it('ignores unknown updates', () => {
      const before = started();
      const after = run(before, upd({ sessionUpdate: 'available_commands_update', availableCommands: [] }), upd({ sessionUpdate: 'user_message_chunk' }));
      expect(after.items).toEqual(before.items);
   });

   it('parses antares tool name', () => {
      expect(parseAntaresToolName('mcp__antares__search_tables')).toBe('search_tables');
      expect(parseAntaresToolName('Bash')).toBeNull();
   });
});

describe('AI chat access requests', () => {
   it('access request item is added and answered once', async () => {
      const { addAccessRequest, setAccessStatus } = await import('../../../src/renderer/libs/ai/chatModel');
      let state = addAccessRequest(emptyChat(), { id: 'r1', tabUid: 't1', tabName: 'Query #1', reason: 'fix the join' });
      expect(state.items[0]).toMatchObject({ kind: 'access', tabUid: 't1', reason: 'fix the join', status: 'open' });
      state = setAccessStatus(state, 'r1', 'granted');
      state = setAccessStatus(state, 'r1', 'denied');
      expect(state.items[0]).toMatchObject({ status: 'granted' });
   });
});

describe('AI chat agent commands', () => {
   it('stores available commands and replaces them on a new update', () => {
      let state = run(emptyChat(), upd({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'plan', description: 'Make a plan' }] }));
      expect(state.commands).toEqual([{ name: 'plan', description: 'Make a plan' }]);
      expect(state.items).toEqual([]);
      state = run(state, upd({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'review' }] }));
      expect(state.commands).toEqual([{ name: 'review', description: '' }]);
   });
});
