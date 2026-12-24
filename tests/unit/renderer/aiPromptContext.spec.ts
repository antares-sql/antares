import { describe, expect, it } from 'vitest';

import { buildPromptBlocks, planPromptBlock, TAB_CONTEXT_MAX } from '../../../src/renderer/libs/ai/promptContext';

const base = {
   text: 'Which tables reference users?',
   connectionUid: 'c1',
   engine: 'pg',
   version: 'PostgreSQL 16.2',
   schema: 'public',
   tab: { uid: 't1', name: 'Query #1', content: 'SELECT * FROM users;' },
   chips: ['schema', 'tab'] as ('schema' | 'tab')[]
};

describe('AI prompt context', () => {
   it('includes engine and schema, not the connection (the session is bound to it)', () => {
      const [context] = buildPromptBlocks(base);
      expect(context).toEqual({ type: 'text', text: 'Context: pg PostgreSQL 16.2 · schema "public"' });
   });

   it('ends with the user text', () => {
      expect(buildPromptBlocks(base).at(-1)).toEqual({ type: 'text', text: base.text });
   });

   it('removed chip is not sent', () => {
      const blocks = buildPromptBlocks({ ...base, chips: ['tab'] });
      expect(JSON.stringify(blocks)).not.toContain('public');
   });

   it('only the engine without chips', () => {
      expect(buildPromptBlocks({ ...base, chips: [] })).toEqual([{ type: 'text', text: 'Context: pg PostgreSQL 16.2' }, { type: 'text', text: base.text }]);
   });

   it('active tab becomes a resource', () => {
      const blocks = buildPromptBlocks(base);
      expect(blocks[1]).toEqual({
         type: 'resource',
         uri: 'antares://conn/c1/tab/t1',
         mimeType: 'text/x-sql',
         title: 'Query #1',
         text: 'SELECT * FROM users;'
      });
   });

   it('truncates huge tab', () => {
      const blocks = buildPromptBlocks({ ...base, tab: { ...base.tab, content: 'x'.repeat(10 * 1024 * 1024) } });
      const tab = blocks[1] as { text: string };
      expect(tab.text.length).toBe(TAB_CONTEXT_MAX + '\n-- [truncated by Antares]'.length);
      expect(tab.text.endsWith('\n-- [truncated by Antares]')).toBe(true);
   });

   it('no tab block without a query tab or with an empty one', () => {
      expect(buildPromptBlocks({ ...base, tab: null })).toHaveLength(2);
      expect(buildPromptBlocks({ ...base, tab: { ...base.tab, content: '  ' } })).toHaveLength(2);
   });
});

describe('AI prompt context: mentioned tables', () => {
   it('prompt lists mentioned tables', () => {
      const blocks = buildPromptBlocks({ ...base, tables: ['shop.orders', 'crm.users'] });
      expect(blocks).toContainEqual({ type: 'text', text: 'Tables mentioned by the user: shop.orders, crm.users (read them with describe_table).' });
      expect(blocks.at(-1)).toEqual({ type: 'text', text: base.text });
   });

   it('no block without mentioned tables', () => {
      expect(JSON.stringify(buildPromptBlocks({ ...base, tables: [] }))).not.toContain('Tables mentioned');
   });

   it('mentioned query tabs are sent as documents, the active one once', () => {
      const tabs = [
         { uid: 'q2', name: 'Report', content: 'SELECT 2' },
         { uid: 'q3', name: 'Draft', content: '  ' }
      ];
      const blocks = buildPromptBlocks({ ...base, tab: { uid: 'q2', name: 'Report', content: 'SELECT 2' }, chips: ['tab'], tabs });
      expect(blocks.filter(b => b.type === 'resource')).toHaveLength(1);
      expect(blocks).toContainEqual({ type: 'text', text: 'Query tab "Draft" mentioned by the user is empty.' });

      const other = buildPromptBlocks({ ...base, tab: null, chips: [], tabs: [{ uid: 'q4', name: 'Other', content: 'SELECT 4' }] });
      expect(other).toContainEqual(expect.objectContaining({ type: 'resource', uri: 'antares://conn/c1/tab/q4', title: 'Other', text: 'SELECT 4' }));
   });

   it('prompt lists mentioned schemas', () => {
      const blocks = buildPromptBlocks({ ...base, schemas: ['shop', 'crm'] });
      expect(blocks).toContainEqual({ type: 'text', text: 'Schemas mentioned by the user: shop, crm (list their tables with search_tables and the schema argument).' });
      expect(JSON.stringify(buildPromptBlocks({ ...base, schemas: [] }))).not.toContain('Schemas mentioned');
   });
});

describe('AI prompt context: earlier conversation', () => {
   it('transcript of user and agent messages with tool names', async () => {
      const { conversationTranscript } = await import('../../../src/renderer/libs/ai/promptContext');
      const text = conversationTranscript([
         { kind: 'user', id: '1', text: 'Which tables?', chips: [] },
         { kind: 'tool', id: '2', callId: 'c2', title: 'x', toolKind: 'read', status: 'completed', output: '{}', antaresTool: 'search_tables' },
         { kind: 'agent', id: '3', text: 'orders and users', done: true },
         { kind: 'notice', id: '4', code: 'cancelled', text: '' }
      ]);
      expect(text).toBe('User: Which tables?\n[tool search_tables]\nAgent: orders and users');
   });

   it('keeps the most recent part within the limit', async () => {
      const { conversationTranscript } = await import('../../../src/renderer/libs/ai/promptContext');
      const items = Array.from({ length: 50 }, (_, i) => ({ kind: 'user' as const, id: String(i), text: `message ${i}`, chips: [] as never[] }));
      const text = conversationTranscript(items, 60);
      expect(text.length).toBeLessThanOrEqual(60);
      expect(text.endsWith('User: message 49')).toBe(true);
   });
});

describe('AI prompt context: a query plan', () => {
   const plan = { analyzed: false, root: { operation: 'Seq Scan', object: 'users' } };

   it('gives the query and its plan before the user text', () => {
      const blocks = buildPromptBlocks({ ...base, context: [planPromptBlock('SELECT * FROM users', plan)] });
      expect(blocks.at(-1)).toEqual({ type: 'text', text: base.text });
      const block = blocks.at(-2) as { type: 'text'; text: string };
      expect(block.text).toContain('SELECT * FROM users');
      expect(block.text).toContain('"operation": "Seq Scan"');
      expect(block.text).toContain('estimated');
   });

   it('says when the plan has the real timings, and works without the query (an EXPLAIN written in the tab)', () => {
      const block = planPromptBlock(null, { ...plan, analyzed: true }) as { type: 'text'; text: string };
      expect(block.text).toContain('real timings');
      expect(block.text).not.toContain('```sql');
   });
});
