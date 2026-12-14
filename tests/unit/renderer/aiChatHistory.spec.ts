import { describe, expect, it } from 'vitest';

import { AiSavedChat, chatTitle, MAX_SAVED_CHATS, restoreItems, savedItems, upsertSavedChat } from '../../../src/renderer/libs/ai/chatHistory';
import { AiChatItem } from '../../../src/renderer/libs/ai/chatModel';

const user = (text: string): AiChatItem => ({ kind: 'user', id: `u-${text}`, text, chips: [] });
const saved = (id: string, updatedAt: number, connectionUid = 'c1'): AiSavedChat =>
   ({ id, connectionUid, agentId: 'a', agentName: 'A', title: id, createdAt: updatedAt, updatedAt, items: [user(id)] });

describe('AI chat history', () => {
   it('the title is the first line of the first message, cut', () => {
      expect(chatTitle([user('  Which tables\nhave no index?'), user('second')])).toBe('Which tables');
      expect(chatTitle([user('x'.repeat(100))])).toBe(`${'x'.repeat(59)}…`);
      expect(chatTitle([])).toBe('');
   });

   it('a saved chat replaces its older copy and goes first', () => {
      const list = [saved('a', 1), saved('b', 2)];
      const next = upsertSavedChat(list, { ...saved('a', 3), title: 'new' });
      expect(next.map(c => c.id)).toEqual(['a', 'b']);
      expect(next[0].title).toBe('new');
      expect(list.map(c => c.title)).toEqual(['a', 'b']); // not mutated
   });

   it(`keeps the ${MAX_SAVED_CHATS} most recent chats`, () => {
      let list: AiSavedChat[] = [];
      for (let i = 0; i < MAX_SAVED_CHATS + 5; i++) list = upsertSavedChat(list, saved(`c${i}`, i));
      expect(list).toHaveLength(MAX_SAVED_CHATS);
      expect(list[0].id).toBe(`c${MAX_SAVED_CHATS + 4}`);
      expect(list.some(c => c.id === 'c0')).toBe(false);
   });

   it('a reopened chat has nothing pending', () => {
      const items: AiChatItem[] = [
         user('hi'),
         { kind: 'agent', id: 'x1', text: 'partial', done: false },
         { kind: 'tool', id: 'x2', callId: 'c', title: 't', toolKind: null, status: 'in_progress', output: '', antaresTool: null },
         { kind: 'access', id: 'x3', tabUid: 't', tabName: 'Q', reason: 'r', status: 'open' }
      ];
      const restored = restoreItems(items);
      expect(restored[1]).toMatchObject({ kind: 'agent', done: true });
      expect(restored[2]).toMatchObject({ kind: 'tool', status: 'failed' });
      expect(restored[3]).toMatchObject({ kind: 'access', status: 'denied' });
      // new ids: they never collide with the items of this run
      expect(new Set(restored.map(i => i.id)).size).toBe(4);
      expect(restored.map(i => i.id)).not.toContain('x1');
   });

   it('long tool outputs are cut when saved', () => {
      const items: AiChatItem[] = [{ kind: 'tool', id: 'x', callId: 'c', title: 't', toolKind: null, status: 'completed', output: 'y'.repeat(20000), antaresTool: null }];
      const [tool] = savedItems(items);
      expect(tool.kind === 'tool' && tool.output.length).toBeLessThan(5000);
   });
});
