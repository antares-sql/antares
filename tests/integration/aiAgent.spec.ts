/**
 * End-to-end AI agent prototype: real session manager, scripted fake agent process,
 * Antares MCP server over HTTP, real database (SQLite and PostgreSQL).
 *
 * Run: npm run test:db:up && npm run test:integration -- tests/integration/aiAgent.spec.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AiSessionEvent, AiTabState } from '../../src/common/interfaces/ai';
import { ChartConfig } from '../../src/common/interfaces/charts';
import { AgentSessionManager } from '../../src/main/libs/ai/AgentSessionManager';
import { createTabBridge } from '../../src/main/libs/ai/tabBridge';
import { handleTabAction, TabActionDeps } from '../../src/renderer/libs/ai/tabActions';
import { fakeAgentConfig, FakeStep } from '../helpers/fakeAgentScripts';
import { getTestEngines } from './helpers/engines';

const PARENT = 'ai_e2e_parent';
const CHILD = 'ai_e2e_child';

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

/** In-memory query tabs of one workspace */
function memoryTabs () {
   const tabs: { uid: string; name: string; content: string; ai?: AiTabState; chart?: ChartConfig }[] = [];
   const deps: TabActionDeps = {
      tabs: () => tabs,
      activeTabUid: () => tabs.at(-1)?.uid ?? null,
      newQueryTab: (_w: string, content: string, ai: AiTabState): string => {
         tabs.push({ uid: `t${tabs.length + 1}`, name: ai.title ?? 'Query', content, ai });
         return tabs.at(-1).uid;
      },
      writeContent: (_w: string, uid: string, content: string) => {
         tabs.find(t => t.uid === uid).content = content;
      },
      setAccess: (_w: string, uid: string, access: boolean) => {
         const tab = tabs.find(t => t.uid === uid);
         tab.ai = { ...tab.ai, access };
      },
      askAccess: async () => false,
      markWorking: () => undefined,
      setChart: (_w: string, uid: string, chart: ChartConfig) => {
         tabs.find(t => t.uid === uid).chart = chart;
      }
   };
   return { tabs, deps };
}

let fakeTabs = memoryTabs();

for (const engine of getTestEngines().filter(e => e.name === 'sqlite' || e.name === 'pg')) {
   describe.sequential(`${engine.name} AI agent end-to-end`, { timeout: 30000 }, () => {
      const { schema, types } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const q = (id: string) => `"${id}"`;
      const qualified = (id: string) => engine.name === 'sqlite' ? q(id) : `${q(schema)}.${q(id)}`;
      const drop = async (id: string) => {
         try {
            await client.raw(`DROP TABLE ${qualified(id)}`);
         }
         catch (_) {}
      };

      const agentFor = (steps: FakeStep[]) => fakeAgentConfig('describe', { FAKE_AGENT_SCRIPT: JSON.stringify(steps) });
      const describeChild: FakeStep[] = [{ mcp: 'describe_table', args: { schema, table: CHILD } }];

      const run = async (ai: object, steps: FakeStep[]) => {
         const events: AiSessionEvent[] = [];
         // A fake renderer answers the tab requests with the real tab actions over in-memory tabs
         const tabs = createTabBridge(req => {
            setTimeout(() => {
               try {
                  tabs.respond({ requestId: req.requestId, ok: true, result: handleTabAction(fakeTabs.deps, req.workspaceUid, req.request) });
               }
               catch (err) {
                  tabs.respond({ requestId: req.requestId, ok: false, error: (err as Error).message });
               }
            });
         });
         const manager = new AgentSessionManager({ connections: { w1: client }, emit: e => events.push(e), isEnabled: () => true, tabs });
         const result = await manager.prompt({
            workspaceUid: 'w1',
            agent: agentFor(steps),
            connection: { uid: 'w1', name: `Docker ${engine.name}`, client: engine.name, ai } as never,
            schema,
            prompt: [{ type: 'text', text: 'describe the child table' }]
         });
         const toolText = events
            .map(e => e.update as { sessionUpdate?: string; content?: { content: { text: string } }[] })
            .filter(u => u?.sessionUpdate === 'tool_call_update')
            .map(u => u.content[0].content.text)
            .join('\n');
         return { manager, events, result, toolText };
      };

      beforeAll(async () => {
         client = await engine.connect();
         await drop(CHILD);
         await drop(PARENT);
         await client.raw(`CREATE TABLE ${qualified(PARENT)} (${q('id')} ${types.int} NOT NULL PRIMARY KEY)`);
         await client.raw(`CREATE TABLE ${qualified(CHILD)} (
            ${q('id')} ${types.int} NOT NULL PRIMARY KEY,
            ${q('parent_id')} ${types.int},
            CONSTRAINT ${q('fk_ai_e2e')} FOREIGN KEY (${q('parent_id')}) REFERENCES ${qualified(PARENT)} (${q('id')})
         )`);
      });

      afterAll(async () => {
         if (!client) return;
         await drop(CHILD);
         await drop(PARENT);
         await client.destroy();
      });

      it('the agent reads the structure through Antares', async () => {
         const { manager, result, toolText } = await run({ preset: 'development' }, describeChild);
         expect(result.stopReason).toBe('end_turn');
         const description = JSON.parse(toolText);
         expect(description.foreignKeys[0].refTable).toBe(PARENT);
         expect(description.columns.map((c: { name: string }) => c.name)).toEqual(['id', 'parent_id']);
         await manager.stopAll();
      });

      it('excluded tables stay invisible', async () => {
         const { manager, toolText } = await run({ preset: 'development', excludedTables: [CHILD] }, describeChild);
         expect(toolText).toBe(`Table \`${schema}.${CHILD}\` not found. Use search_tables to list available tables.`);
         await manager.stopAll();
      });

      it('the agent proposes a change and reads that it was not run', async () => {
         fakeTabs = memoryTabs();
         const { manager, toolText } = await run({ preset: 'custom', dataAccess: 'structureOnly' }, [
            { mcp: 'propose_change', args: { sql: `UPDATE ${CHILD} SET parent_id = NULL`, reason: 'detach', preview_sql: `SELECT * FROM ${CHILD}` } },
            { mcp: 'get_tab_result', args: { tab_id: 't1' } }
         ]);
         expect(toolText).toContain('"tabId": "t1"');
         expect(toolText).toContain('"lastRun": null');
         expect(fakeTabs.tabs[0]).toMatchObject({ content: `UPDATE ${CHILD} SET parent_id = NULL`, ai: { access: true, reason: 'detach' } });
         await manager.stopAll();
      });

      it('the agent sets a chart on its tab without seeing any value', async () => {
         fakeTabs = memoryTabs();
         const { manager, toolText } = await run({ preset: 'custom', dataAccess: 'structureOnly' }, [
            { mcp: 'open_query_tab', args: { sql: `SELECT parent_id, count(*) AS n FROM ${CHILD} GROUP BY parent_id` } },
            { mcp: 'set_chart', args: { tab_id: 't1', type: 'bar', x: 'parent_id', y: ['n'] } }
         ]);
         // Not run yet: kept for the first run
         expect(toolText).toContain('"pending": true');
         expect(fakeTabs.tabs[0].chart).toEqual({ v: 1, type: 'bar', x: 'parent_id', y: ['n'] });
         await manager.stopAll();
      });

      it('no agent process survives stopAll', async () => {
         const { manager } = await run({ preset: 'development' }, [{ say: 'hello' }]);
         // the agent pid is read from the manager's session
         const pids = [...(manager as unknown as { sessions: Map<string, { session: Promise<{ pid: number }> }> }).sessions.values()];
         const pid = (await pids[0].session).pid;
         expect(isAlive(pid)).toBe(true);
         await manager.stopAll();
         expect(await waitUntil(() => !isAlive(pid))).toBe(true);
      });
   });
}
