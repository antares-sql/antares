import { describe, expect, it, vi } from 'vitest';

import { AiTabState } from '../../../src/common/interfaces/ai';
import { ChartConfig } from '../../../src/common/interfaces/charts';
import { textVersion } from '../../../src/common/libs/textVersion';
import { handleTabAction, MAX_AGENT_TABS, TabActionDeps } from '../../../src/renderer/libs/ai/tabActions';

interface FakeTab { uid: string; name: string; content: string; ai?: AiTabState }

function fakeDeps (initial: FakeTab[] = [], answer = true) {
   const tabs: FakeTab[] = initial.map(t => ({ ...t }));
   let n = 0;
   const deps: TabActionDeps = {
      tabs: () => tabs,
      activeTabUid: () => tabs.at(-1)?.uid ?? null,
      newQueryTab: (_w, content, ai) => {
         const uid = `t${++n}`;
         tabs.push({ uid, name: ai.title, content, ai });
         return uid;
      },
      writeContent: (_w, uid, content) => {
         tabs.find(t => t.uid === uid).content = content;
      },
      setAccess: (_w, uid, access) => {
         const tab = tabs.find(t => t.uid === uid);
         tab.ai = { ...tab.ai, access };
      },
      askAccess: vi.fn(async () => answer),
      markWorking: vi.fn(),
      setChart: vi.fn()
   };
   return { deps, tabs };
}

const user = (uid: string, content = 'SELECT 1'): FakeTab => ({ uid, name: `Query ${uid}`, content });

describe('AI tab actions', () => {
   it('lists the query tabs with their access', async () => {
      const { deps } = fakeDeps([user('u1'), { ...user('u2'), ai: { access: true } }]);
      expect(await handleTabAction(deps, 'w', { action: 'list' })).toEqual({
         tabs: [
            { tabId: 'u1', name: 'Query u1', access: false, active: false },
            { tabId: 'u2', name: 'Query u2', access: true, active: true }
         ]
      });
   });

   it('open creates a tab with access and returns its version', async () => {
      const { deps, tabs } = fakeDeps();
      expect(await handleTabAction(deps, 'w', { action: 'open', sql: 'SELECT 1', title: 'Users' }))
         .toEqual({ tabId: 't1', version: textVersion('SELECT 1') });
      expect(tabs[0].ai).toMatchObject({ access: true, byAgent: true, title: 'Users' });
      expect(deps.markWorking).toHaveBeenCalledWith('w', 't1');
   });

   it('open refuses more than the agent tab limit', async () => {
      const { deps } = fakeDeps();
      for (let i = 0; i < MAX_AGENT_TABS; i++) await handleTabAction(deps, 'w', { action: 'open', sql: 'x', title: 'x' });
      await expect(handleTabAction(deps, 'w', { action: 'open', sql: 'x', title: 'x' }))
         .rejects.toThrow(`Too many AI tabs open (${MAX_AGENT_TABS}): reuse one with write_to_tab.`);
   });

   it('read needs access', async () => {
      const { deps } = fakeDeps([user('u1', 'SELECT 42')]);
      await expect(handleTabAction(deps, 'w', { action: 'read', tabUid: 'u1' }))
         .rejects.toThrow('No access to tab `u1`: ask the user with request_tab_access.');
   });

   it('read returns sql and version of a tab with access', async () => {
      const { deps } = fakeDeps([{ ...user('u1', 'SELECT 42'), ai: { access: true } }]);
      expect(await handleTabAction(deps, 'w', { action: 'read', tabUid: 'u1' }))
         .toEqual({ tabId: 'u1', sql: 'SELECT 42', version: textVersion('SELECT 42') });
   });

   it('write with the current version replaces the sql', async () => {
      const { deps, tabs } = fakeDeps([{ ...user('u1', 'SELECT 1'), ai: { access: true } }]);
      expect(await handleTabAction(deps, 'w', { action: 'write', tabUid: 'u1', sql: 'SELECT 2', version: textVersion('SELECT 1') }))
         .toEqual({ tabId: 'u1', version: textVersion('SELECT 2') });
      expect(tabs[0].content).toBe('SELECT 2');
   });

   it('write is refused when the user changed the tab since the read', async () => {
      const { deps, tabs } = fakeDeps([{ ...user('u1', 'SELECT 1 -- edited by the user'), ai: { access: true } }]);
      await expect(handleTabAction(deps, 'w', { action: 'write', tabUid: 'u1', sql: 'SELECT 2', version: textVersion('SELECT 1') }))
         .rejects.toThrow('Tab `u1` changed since you read it: read it again with read_tab.');
      expect(tabs[0].content).toBe('SELECT 1 -- edited by the user');
   });

   it('write is refused without access or on a missing tab', async () => {
      const { deps } = fakeDeps([user('u1')]);
      await expect(handleTabAction(deps, 'w', { action: 'write', tabUid: 'u1', sql: 'x', version: textVersion('SELECT 1') }))
         .rejects.toThrow('No access to tab `u1`');
      await expect(handleTabAction(deps, 'w', { action: 'read', tabUid: 'zz' })).rejects.toThrow('Tab `zz` not found.');
   });

   it('propose opens a tab with access, reason and preview', async () => {
      const { deps, tabs } = fakeDeps();
      await handleTabAction(deps, 'w', { action: 'propose', sql: 'UPDATE t SET a = 1 WHERE id = 1', reason: 'fix', previewSql: 'SELECT * FROM t WHERE id = 1' });
      expect(tabs[0].ai).toMatchObject({ access: true, byAgent: true, reason: 'fix', previewSql: 'SELECT * FROM t WHERE id = 1' });
   });

   it('request asks the user and grants access', async () => {
      const { deps, tabs } = fakeDeps([user('u1')]);
      expect(await handleTabAction(deps, 'w', { action: 'request', tabUid: 'u1', reason: 'to fix the join' })).toEqual({ access: true });
      expect(deps.askAccess).toHaveBeenCalledWith('w', { tabUid: 'u1', tabName: 'Query u1', reason: 'to fix the join' });
      expect(tabs[0].ai.access).toBe(true);
   });

   it('request denied is a refusal', async () => {
      const { deps, tabs } = fakeDeps([user('u1')], false);
      await expect(handleTabAction(deps, 'w', { action: 'request', tabUid: 'u1', reason: 'x' }))
         .rejects.toThrow('The user denied access to tab `u1`.');
      expect(tabs[0].ai?.access).toBeFalsy();
   });

   it('request on a tab with access does not ask', async () => {
      const { deps } = fakeDeps([{ ...user('u1'), ai: { access: true } }]);
      expect(await handleTabAction(deps, 'w', { action: 'request', tabUid: 'u1', reason: 'x' })).toEqual({ access: true });
      expect(deps.askAccess).not.toHaveBeenCalled();
   });

   it('result reports not run yet then the last run', async () => {
      const { deps, tabs } = fakeDeps([{ ...user('u1'), ai: { access: true } }]);
      expect(await handleTabAction(deps, 'w', { action: 'result', tabUid: 'u1' })).toEqual({ lastRun: null });
      tabs[0].ai.lastRun = { status: 'success', affectedRows: 3, rows: 0, sql: 'x', at: 1 };
      expect(await handleTabAction(deps, 'w', { action: 'result', tabUid: 'u1' })).toMatchObject({ lastRun: { affectedRows: 3 } });
   });

   describe('set_chart', () => {
      const chart: ChartConfig = { v: 1, type: 'line', x: 'mese', y: ['totale'] };
      const run = (columns: string[][]) => ({ status: 'success' as const, affectedRows: null as number, rows: 3, sql: 'x', at: 1, columns });

      it('needs access', async () => {
         const { deps } = fakeDeps([user('u1')]);
         await expect(handleTabAction(deps, 'w', { action: 'chart', tabUid: 'u1', chart })).rejects.toThrow(/No access/);
         expect(deps.setChart).not.toHaveBeenCalled();
      });

      it('before any run the chart is kept and applied at the first run', async () => {
         const { deps } = fakeDeps([{ ...user('u1'), ai: { access: true } }]);
         expect(await handleTabAction(deps, 'w', { action: 'chart', tabUid: 'u1', chart })).toEqual({ applied: false, pending: true });
         expect(deps.setChart).toHaveBeenCalledWith('w', 'u1', chart);
      });

      it('with the columns of the last run it is applied', async () => {
         const { deps } = fakeDeps([{ ...user('u1'), ai: { access: true, lastRun: run([['mese', 'totale']]) } }]);
         expect(await handleTabAction(deps, 'w', { action: 'chart', tabUid: 'u1', chart })).toEqual({ applied: true });
         expect(deps.setChart).toHaveBeenCalledWith('w', 'u1', chart);
      });

      it('missing columns are refused, naming the columns of the result (never values)', async () => {
         const { deps } = fakeDeps([{ ...user('u1'), ai: { access: true, lastRun: run([['mese', 'importo']]) } }]);
         const refusal = handleTabAction(deps, 'w', { action: 'chart', tabUid: 'u1', chart });
         await expect(refusal).rejects.toThrow('Column(s) not in the result: totale.');
         // The columns of the result are not listed: the user may have run a query on a table hidden from the agent
         await expect(handleTabAction(deps, 'w', { action: 'chart', tabUid: 'u1', chart })).rejects.not.toThrow(/importo/);
         expect(deps.setChart).not.toHaveBeenCalled();
      });

      it('after the agent rewrote the tab, the last run is stale: the chart waits for the next run', async () => {
         const { deps } = fakeDeps([{ ...user('u1'), ai: { access: true, lastRun: run([['old']]), lastWriteAt: 2 } }]);
         expect(await handleTabAction(deps, 'w', { action: 'chart', tabUid: 'u1', chart })).toEqual({ applied: false, pending: true });
         expect(deps.setChart).toHaveBeenCalledWith('w', 'u1', chart);
      });

      it('get_tab_result never returns the column names', async () => {
         const { deps } = fakeDeps([{ ...user('u1'), ai: { access: true, lastRun: run([['secret_col']]) } }]);
         expect(JSON.stringify(await handleTabAction(deps, 'w', { action: 'result', tabUid: 'u1' }))).not.toContain('secret_col');
      });

      it('a result index out of range is refused', async () => {
         const { deps } = fakeDeps([{ ...user('u1'), ai: { access: true, lastRun: run([['mese', 'totale']]) } }]);
         await expect(handleTabAction(deps, 'w', { action: 'chart', tabUid: 'u1', chart: { ...chart, resultIndex: 1 } }))
            .rejects.toThrow('The last run returned 1 result set(s) with rows: result_index starts from 0.');
      });
   });

   it('the values quoted in a run error do not reach the agent', async () => {
      const error = 'Duplicate entry \'mario@example.com\' for key \'users.email\'';
      const { deps, tabs } = fakeDeps([{ ...user('u1'), ai: { access: true, lastRun: { status: 'error', affectedRows: null, rows: 0, error, sql: 'x', at: 1 } } }]);
      expect(await handleTabAction(deps, 'w', { action: 'result', tabUid: 'u1' }))
         .toMatchObject({ lastRun: { status: 'error', error: 'Duplicate entry \'…\' for key \'users.email\'' } });
      // The tab keeps the full message for the user
      expect(tabs[0].ai.lastRun.error).toBe(error);
   });
});
