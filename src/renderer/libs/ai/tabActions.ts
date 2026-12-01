import { AiTabAction, AiTabState } from 'common/interfaces/ai';

/*
 * Requests of the agent's MCP tools on the query tabs of its workspace (§9).
 * Pure over `TabActionDeps`; a thrown Error is a refusal the agent reads.
 */

export const MAX_AGENT_TABS = 5;

export interface TabActionDeps {
   /** Tabs of the workspace written by the agent */
   agentTabs (workspaceUid: string): { uid: string; ai: AiTabState }[];
   /** Opens a query tab and selects it; returns its uid */
   newQueryTab (workspaceUid: string, content: string, title: string, ai: AiTabState): string;
   tab (workspaceUid: string, tabUid: string): { uid: string; content: string; type: string; ai?: AiTabState } | null;
   setContent (workspaceUid: string, tabUid: string, content: string): void;
   activeQueryTab (workspaceUid: string): { uid: string } | null;
   /** Shows a suggested new version of a user tab in the chat */
   addSuggestion (workspaceUid: string, suggestion: { tabUid: string; sql: string; reason: string }): void;
}

function ownTab (deps: TabActionDeps, workspaceUid: string, tabUid: string) {
   const tab = deps.tab(workspaceUid, tabUid);
   if (!tab) throw new Error(`Tab \`${tabUid}\` not found.`);
   if (!tab.ai) throw new Error(`Tab \`${tabUid}\` is not one of your AI tabs.`);
   return tab;
}

export function handleTabAction (deps: TabActionDeps, workspaceUid: string, action: AiTabAction): unknown {
   switch (action.action) {
      case 'open': {
         if (deps.agentTabs(workspaceUid).length >= MAX_AGENT_TABS)
            throw new Error(`Too many AI tabs open (${MAX_AGENT_TABS}): reuse one with write_to_tab.`);
         return { tabId: deps.newQueryTab(workspaceUid, action.sql, action.title, { state: 'agent' }) };
      }
      case 'write': {
         const tab = ownTab(deps, workspaceUid, action.tabUid);
         if (tab.ai.state !== 'agent')
            throw new Error(`The user took control of tab \`${action.tabUid}\`: open a new tab with open_query_tab.`);
         deps.setContent(workspaceUid, tab.uid, action.sql);
         return { tabId: tab.uid };
      }
      case 'propose': {
         if (deps.agentTabs(workspaceUid).length >= MAX_AGENT_TABS)
            throw new Error(`Too many AI tabs open (${MAX_AGENT_TABS}): ask the user to close some.`);
         const ai: AiTabState = { state: 'pending', reason: action.reason, previewSql: action.previewSql };
         return { tabId: deps.newQueryTab(workspaceUid, action.sql, 'Proposed change', ai), state: 'pending' };
      }
      case 'suggest': {
         const active = deps.activeQueryTab(workspaceUid);
         if (!active) throw new Error('No query tab is open: use open_query_tab.');
         deps.addSuggestion(workspaceUid, { tabUid: active.uid, sql: action.sql, reason: action.reason });
         return { shown: true };
      }
      case 'result': {
         const tab = ownTab(deps, workspaceUid, action.tabUid);
         return { state: tab.ai.state, lastRun: tab.ai.lastRun ?? null };
      }
      default:
         throw new Error('Unknown tab action.');
   }
}
