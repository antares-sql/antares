import { AiTabAction, AiTabState } from 'common/interfaces/ai';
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
         const { lastRun } = tab.ai;
         if (!lastRun) return { lastRun: null };
         // The values quoted by the database (e.g. a duplicate email) are data: the agent gets the error without them
         return { lastRun: lastRun.error ? { ...lastRun, error: maskErrorValues(lastRun.error) } : lastRun };
      }
      default:
         throw new Error('Unknown tab action.');
   }
}
