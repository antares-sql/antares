import { AiTabRequest, AiTabState } from 'common/interfaces/ai';

import Ai from '@/ipc-api/Ai';
import { AiQueryTab, handleTabAction, TabActionDeps } from '@/libs/ai/tabActions';
import { useAiChatStore } from '@/stores/aiChat';
import { useWorkspacesStore, WorkspaceTab } from '@/stores/workspaces';

/** AI state of a tab, also from tabs saved by older versions (`state: agent | pending | user`) */
export function aiTabState (tab: { ai?: AiTabState & { state?: string } }): AiTabState | undefined {
   const ai = tab.ai;
   if (!ai) return undefined;
   if (typeof ai.access === 'boolean') return ai;
   return { ...ai, access: ai.state === 'agent' || ai.state === 'pending', byAgent: true };
}

export const queryTabName = (tab: WorkspaceTab) => aiTabState(tab)?.title || tab.elementName || `Query #${tab.index}`;

/** The real tabs: the workspaces store */
export const tabActionDeps: TabActionDeps = {
   tabs (uid): AiQueryTab[] {
      const workspace = useWorkspacesStore().getWorkspace(uid);
      return (workspace?.tabs ?? [])
         .filter(t => t.type === 'query')
         .map(t => ({ uid: t.uid, name: queryTabName(t), content: t.content ?? '', ai: aiTabState(t) }));
   },
   activeTabUid (uid) {
      return useWorkspacesStore().getWorkspace(uid)?.selectedTab ?? null;
   },
   newQueryTab (uid, content, ai) {
      return useWorkspacesStore().newAiQueryTab({ uid, content, ai });
   },
   writeContent (uid, tabUid, content) {
      const store = useWorkspacesStore();
      const tab = store.getWorkspace(uid)?.tabs.find(t => t.uid === tabUid);
      if (!tab) return;
      // The open editor applies it as one transaction (Ctrl+Z undoes it); the timestamp makes it flash the changed lines
      store.setTabAi({ uid, tab: tabUid, ai: { ...aiTabState(tab), lastWriteAt: Date.now() } });
      store.updateTabContent({ uid, tab: tabUid, type: tab.type, schema: tab.schema, content, elementName: tab.elementName, filePath: tab.filePath });
   },
   setAccess (uid, tabUid, access) {
      useWorkspacesStore().setTabAccess({ uid, tab: tabUid, access });
   },
   askAccess (uid, request) {
      return useAiChatStore().requestAccess(uid, request);
   },
   markWorking (uid, tabUid) {
      useAiChatStore().markWorking(uid, tabUid);
   },
   setChart (uid, tabUid, chart) {
      useWorkspacesStore().updateTabChart({ uid, tab: tabUid, chart, resultView: 'chart' });
   }
};

let installed = false;

/** Answers the `ai-tab-request`s of the MCP tools (once per window) */
export function installTabRequests () {
   if (installed) return;
   installed = true;
   Ai.onTabRequest(async ({ requestId, workspaceUid, request }: AiTabRequest) => {
      try {
         const result = await handleTabAction(tabActionDeps, workspaceUid, request);
         Ai.respondTab({ requestId, ok: true, result });
      }
      catch (err) {
         Ai.respondTab({ requestId, ok: false, error: (err as Error).message });
      }
   });
}
