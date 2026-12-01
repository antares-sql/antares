import { AiTabRequest } from 'common/interfaces/ai';

import Ai from '@/ipc-api/Ai';
import { handleTabAction, TabActionDeps } from '@/libs/ai/tabActions';
import { useAiChatStore } from '@/stores/aiChat';
import { useWorkspacesStore } from '@/stores/workspaces';

/** The real tabs: the workspaces store */
export const tabActionDeps: TabActionDeps = {
   agentTabs (uid) {
      const workspace = useWorkspacesStore().getWorkspace(uid);
      return (workspace?.tabs ?? []).filter(t => t.ai).map(t => ({ uid: t.uid, ai: t.ai }));
   },
   newQueryTab (uid, content, title, ai) {
      return useWorkspacesStore().newAiQueryTab({ uid, content, ai: { ...ai, title } });
   },
   tab (uid, tabUid) {
      const tab = useWorkspacesStore().getWorkspace(uid)?.tabs.find(t => t.uid === tabUid);
      return tab ? { uid: tab.uid, content: tab.content ?? '', type: tab.type, ai: tab.ai } : null;
   },
   setContent (uid, tabUid, content) {
      const store = useWorkspacesStore();
      const tab = store.getWorkspace(uid)?.tabs.find(t => t.uid === tabUid);
      if (tab) store.updateTabContent({ uid, tab: tabUid, type: tab.type, schema: tab.schema, content, elementName: tab.elementName, filePath: tab.filePath });
   },
   activeQueryTab (uid) {
      const workspace = useWorkspacesStore().getWorkspace(uid);
      const tab = workspace?.tabs.find(t => t.uid === workspace.selectedTab);
      return tab?.type === 'query' ? { uid: tab.uid } : null;
   },
   addSuggestion (uid, suggestion) {
      useAiChatStore().addSuggestion(uid, suggestion);
   }
};

let installed = false;

/** Answers the `ai-tab-request`s of the MCP tools (once per window) */
export function installTabRequests () {
   if (installed) return;
   installed = true;
   Ai.onTabRequest(({ requestId, workspaceUid, request }: AiTabRequest) => {
      try {
         const result = handleTabAction(tabActionDeps, workspaceUid, request);
         Ai.respondTab({ requestId, ok: true, result });
      }
      catch (err) {
         Ai.respondTab({ requestId, ok: false, error: (err as Error).message });
      }
   });
}
