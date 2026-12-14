import { AiTabAction, AiTabState } from 'common/interfaces/ai';
import { ChartConfig } from 'common/interfaces/charts';
import { validateChartConfig } from 'common/libs/charts/chartConfig';
import { maskErrorValues } from 'common/libs/maskErrorValues';
import { textVersion } from 'common/libs/textVersion';

/*
 * Requests of the agent's MCP tools on the query tabs of its workspace.
 * The agent reads and writes only tabs it has access to (its own, or granted by the user); it never runs them.
 * Writes carry the version the agent read, so the user's later changes are never overwritten.
 * Pure over `TabActionDeps`; a thrown Error is a refusal the agent reads.
 */

export const MAX_AGENT_TABS = 5;

export interface AiQueryTab { uid: string; name: string; content: string; ai?: AiTabState }

export interface TabActionDeps {
   /** Query tabs of the workspace */
   tabs (workspaceUid: string): AiQueryTab[];
   activeTabUid (workspaceUid: string): string | null;
   /** Opens a query tab and selects it; returns its uid */
   newQueryTab (workspaceUid: string, content: string, ai: AiTabState): string;
   /** Replaces the SQL of a tab through its editor (undoable) */
   writeContent (workspaceUid: string, tabUid: string, content: string): void;
   setAccess (workspaceUid: string, tabUid: string, access: boolean): void;
   /** Asks the user in the chat; resolves with the answer */
   askAccess (workspaceUid: string, request: { tabUid: string; tabName: string; reason: string }): Promise<boolean>;
   /** The agent is working on this tab in the current turn (animation) */
   markWorking (workspaceUid: string, tabUid: string): void;
   /** Gives the tab this chart and shows the chart view */
   setChart (workspaceUid: string, tabUid: string, chart: ChartConfig): void;
}

function findTab (deps: TabActionDeps, workspaceUid: string, tabUid: string): AiQueryTab {
   const tab = deps.tabs(workspaceUid).find(t => t.uid === tabUid);
   if (!tab) throw new Error(`Tab \`${tabUid}\` not found. Use list_tabs for the ids of the open tabs.`);
   return tab;
}

function accessibleTab (deps: TabActionDeps, workspaceUid: string, tabUid: string): AiQueryTab {
   const tab = findTab(deps, workspaceUid, tabUid);
   if (!tab.ai?.access) throw new Error(`No access to tab \`${tabUid}\`: ask the user with request_tab_access.`);
   return tab;
}

const ownTabsCount = (deps: TabActionDeps, workspaceUid: string) =>
   deps.tabs(workspaceUid).filter(t => t.ai?.byAgent).length;

export async function handleTabAction (deps: TabActionDeps, workspaceUid: string, action: AiTabAction): Promise<unknown> {
   switch (action.action) {
      case 'list': {
         const active = deps.activeTabUid(workspaceUid);
         return {
            tabs: deps.tabs(workspaceUid).map(t => ({ tabId: t.uid, name: t.name, access: !!t.ai?.access, active: t.uid === active }))
         };
      }
      case 'read': {
         const tab = accessibleTab(deps, workspaceUid, action.tabUid);
         deps.markWorking(workspaceUid, tab.uid);
         return { tabId: tab.uid, sql: tab.content, version: textVersion(tab.content) };
      }
      case 'open': {
         if (ownTabsCount(deps, workspaceUid) >= MAX_AGENT_TABS)
            throw new Error(`Too many AI tabs open (${MAX_AGENT_TABS}): reuse one with write_to_tab.`);
         const tabId = deps.newQueryTab(workspaceUid, action.sql, { access: true, byAgent: true, title: action.title });
         deps.markWorking(workspaceUid, tabId);
         return { tabId, version: textVersion(action.sql) };
      }
      case 'write': {
         const tab = accessibleTab(deps, workspaceUid, action.tabUid);
         if (textVersion(tab.content) !== action.version)
            throw new Error(`Tab \`${tab.uid}\` changed since you read it: read it again with read_tab.`);
         deps.writeContent(workspaceUid, tab.uid, action.sql);
         deps.markWorking(workspaceUid, tab.uid);
         return { tabId: tab.uid, version: textVersion(action.sql) };
      }
      case 'propose': {
         if (ownTabsCount(deps, workspaceUid) >= MAX_AGENT_TABS)
            throw new Error(`Too many AI tabs open (${MAX_AGENT_TABS}): ask the user to close some.`);
         const ai: AiTabState = { access: true, byAgent: true, title: 'Proposed change', reason: action.reason, previewSql: action.previewSql };
         const tabId = deps.newQueryTab(workspaceUid, action.sql, ai);
         deps.markWorking(workspaceUid, tabId);
         return { tabId, version: textVersion(action.sql) };
      }
      case 'request': {
         const tab = findTab(deps, workspaceUid, action.tabUid);
         if (tab.ai?.access) return { access: true };
         const granted = await deps.askAccess(workspaceUid, { tabUid: tab.uid, tabName: tab.name, reason: action.reason });
         if (!granted) throw new Error(`The user denied access to tab \`${tab.uid}\`.`);
         deps.setAccess(workspaceUid, tab.uid, true);
         return { access: true };
      }
      case 'result': {
         const tab = accessibleTab(deps, workspaceUid, action.tabUid);
         // Column names stay in the renderer (set_chart checks): they could come from tables hidden from the agent
         if (!tab.ai.lastRun) return { lastRun: null };
         const lastRun = { ...tab.ai.lastRun };
         delete lastRun.columns;
         // The values quoted by the database (e.g. a duplicate email) are data: the agent gets the error without them
         return { lastRun: lastRun.error ? { ...lastRun, error: maskErrorValues(lastRun.error) } : lastRun };
      }
      case 'chart': {
         // The agent names columns only: it never sees the values, the chart is drawn for the user
         const tab = accessibleTab(deps, workspaceUid, action.tabUid);
         const { lastRun, lastWriteAt } = tab.ai;
         // A run older than the agent's last write is of another query: the chart waits for the next run
         const isCurrent = lastRun?.status === 'success' && lastRun.at > (lastWriteAt ?? 0);
         const columns = isCurrent ? lastRun.columns ?? [] : [];
         if (columns.length) {
            const check: { ok: boolean; missing?: string[]; badResultIndex?: boolean } =
               validateChartConfig(action.chart, columns.map(names => ({ fields: names.map(name => ({ name, type: '' })) })));
            if (!check.ok && check.badResultIndex)
               throw new Error(`The last run returned ${columns.length} result set(s) with rows: result_index starts from 0.`);
            // The columns of the result are not listed: the user may have run a query on a table hidden from the agent
            if (!check.ok)
               throw new Error(`Column(s) not in the result: ${check.missing.join(', ')}.`);
         }
         deps.markWorking(workspaceUid, tab.uid);
         deps.setChart(workspaceUid, tab.uid, action.chart);
         // Not run yet: the chart is checked and shown when the user runs the query
         return columns.length ? { applied: true } : { applied: false, pending: true };
      }
      default:
         throw new Error('Unknown tab action.');
   }
}
