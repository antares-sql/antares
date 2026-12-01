import { describe, expect, it } from 'vitest';

import { AiTabState } from '../../../src/common/interfaces/ai';
import { handleTabAction, TabActionDeps } from '../../../src/renderer/libs/ai/tabActions';

interface FakeTab { uid: string; content: string; type: string; ai?: AiTabState; name: string }

function fakeDeps (initial: FakeTab[] = []) {
   const tabs: FakeTab[] = [...initial];
   const suggestions: { tabUid: string; sql: string; reason: string }[] = [];
   let active: string | null = initial.find(t => t.type === 'query')?.uid ?? null;
   let n = 0;
   const deps: TabActionDeps = {
      agentTabs: () => tabs.filter(t => t.ai) as { uid: string; ai: AiTabState }[],
      newQueryTab: (_w, content, title, ai) => {
         const uid = `t${++n}`;
         tabs.push({ uid, content, type: 'query', ai, name: title });
         active = uid;
         return uid;
      },
      tab: (_w, uid) => tabs.find(t => t.uid === uid) ?? null,
      setContent: (_w, uid, content) => {
         tabs.find(t => t.uid === uid).content = content;
      },
      activeQueryTab: () => active ? { uid: active } : null,
      addSuggestion: (_w, s) => {
         suggestions.push(s);
      }
   };
   return { deps,
      tabs,
      suggestions,
      setActive: (uid: string | null) => {
         active = uid;
      } };
}

describe('AI tab actions', () => {
   it('open creates an agent tab', () => {
      const { deps, tabs } = fakeDeps();
      expect(handleTabAction(deps, 'w', { action: 'open', sql: 'SELECT 1', title: 'Users' })).toEqual({ tabId: 't1' });
      expect(tabs[0]).toMatchObject({ content: 'SELECT 1', name: 'Users', ai: { state: 'agent' } });
   });

   it('open refuses the sixth tab', () => {
      const { deps } = fakeDeps();
      for (let i = 0; i < 5; i++) handleTabAction(deps, 'w', { action: 'open', sql: 'x', title: 'x' });
      expect(() => handleTabAction(deps, 'w', { action: 'open', sql: 'x', title: 'x' }))
         .toThrow('Too many AI tabs open (5): reuse one with write_to_tab.');
   });

   it('write updates an agent tab', () => {
      const { deps, tabs } = fakeDeps();
      handleTabAction(deps, 'w', { action: 'open', sql: 'SELECT 1', title: 'x' });
      expect(handleTabAction(deps, 'w', { action: 'write', tabUid: 't1', sql: 'SELECT 2' })).toEqual({ tabId: 't1' });
      expect(tabs[0].content).toBe('SELECT 2');
   });

   it('write refuses a tab the user took', () => {
      const { deps, tabs } = fakeDeps();
      handleTabAction(deps, 'w', { action: 'open', sql: 'SELECT 1', title: 'x' });
      tabs[0].ai.state = 'user';
      expect(() => handleTabAction(deps, 'w', { action: 'write', tabUid: 't1', sql: 'x' }))
         .toThrow('The user took control of tab `t1`: open a new tab with open_query_tab.');
   });

   it('write refuses a non-AI tab or a missing one', () => {
      const { deps } = fakeDeps([{ uid: 'u1', content: 'mine', type: 'query', name: 'Q' }]);
      expect(() => handleTabAction(deps, 'w', { action: 'write', tabUid: 'u1', sql: 'x' })).toThrow('Tab `u1` is not one of your AI tabs.');
      expect(() => handleTabAction(deps, 'w', { action: 'write', tabUid: 'zz', sql: 'x' })).toThrow('Tab `zz` not found.');
   });

   it('propose creates a pending tab with reason and preview', () => {
      const { deps, tabs } = fakeDeps();
      const result = handleTabAction(deps, 'w', { action: 'propose', sql: 'UPDATE t SET a = 1 WHERE id = 2', reason: 'fix', previewSql: 'SELECT * FROM t WHERE id = 2' });
      expect(result).toEqual({ tabId: 't1', state: 'pending' });
      expect(tabs[0].ai).toEqual({ state: 'pending', reason: 'fix', previewSql: 'SELECT * FROM t WHERE id = 2' });
   });

   it('suggest needs an active query tab', () => {
      const { deps, suggestions, setActive } = fakeDeps([{ uid: 'u1', content: 'SELECT 1', type: 'query', name: 'Q' }]);
      expect(handleTabAction(deps, 'w', { action: 'suggest', sql: 'SELECT 2', reason: 'better' })).toEqual({ shown: true });
      expect(suggestions).toEqual([{ tabUid: 'u1', sql: 'SELECT 2', reason: 'better' }]);
      setActive(null);
      expect(() => handleTabAction(deps, 'w', { action: 'suggest', sql: 'x', reason: 'y' })).toThrow('No query tab is open: use open_query_tab.');
   });

   it('result reports not run yet then the last run', () => {
      const { deps, tabs } = fakeDeps();
      handleTabAction(deps, 'w', { action: 'propose', sql: 'x', reason: 'r', previewSql: 'p' });
      expect(handleTabAction(deps, 'w', { action: 'result', tabUid: 't1' })).toEqual({ state: 'pending', lastRun: null });
      tabs[0].ai = { state: 'user', lastRun: { status: 'success', affectedRows: 3, rows: 0, sql: 'x', at: 1 } };
      expect(handleTabAction(deps, 'w', { action: 'result', tabUid: 't1' })).toMatchObject({ state: 'user', lastRun: { affectedRows: 3 } });
   });
});
