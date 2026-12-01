import { AiAgentConfig, AiPromptBlock, AiSessionEvent } from 'common/interfaces/ai';
import { ConnectionParams, IpcResponse } from 'common/interfaces/antares';

import Ai from '@/ipc-api/Ai';
import { announce } from '@/libs/a11y/announce';
import { useConnectionsStore } from '@/stores/connections';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore } from '@/stores/workspaces';

export interface AiWorkspaceContext {
   /** Only what main needs: never the stored credentials */
   connection: Pick<ConnectionParams, 'uid' | 'name' | 'client' | 'ai'>;
   engine: string;
   version: string;
   schema: string | null;
   /** The active query tab */
   tab: { uid: string; name: string; content: string } | null;
}

/** What the AI chat store needs from the rest of the app (replaced in tests) */
export interface AiChatDeps {
   prompt (params: { workspaceUid: string; agent: AiAgentConfig; connection: AiWorkspaceContext['connection']; schema: string | null; prompt: AiPromptBlock[] }): Promise<IpcResponse<{ stopReason: string }>>;
   cancel (workspaceUid: string): Promise<IpcResponse>;
   stop (workspaceUid: string): Promise<IpcResponse>;
   onEvent (cb: (event: AiSessionEvent) => void): () => void;
   workspaceContext (workspaceUid: string): AiWorkspaceContext | null;
   /** The agent selected in the settings */
   agent (): AiAgentConfig | null;
   announce (message: string): void;
   /** Writes an accepted suggestion in the user's tab */
   applySuggestion (workspaceUid: string, tabUid: string, sql: string): void;
}

export const chatDeps: AiChatDeps = {
   prompt: params => Ai.prompt(params as never),
   cancel: uid => Ai.cancel(uid),
   stop: uid => Ai.stop(uid),
   onEvent: cb => Ai.onEvent(cb),
   announce,

   applySuggestion (uid, tabUid, sql) {
      const store = useWorkspacesStore();
      const tab = store.getWorkspace(uid)?.tabs.find(t => t.uid === tabUid);
      if (!tab) return;
      store.updateTabContent({ uid, tab: tabUid, type: tab.type, schema: tab.schema, content: sql, elementName: tab.elementName, filePath: tab.filePath });
      store.selectTab({ uid, tab: tabUid });
   },

   agent () {
      const settings = useSettingsStore();
      return settings.aiAgents.find(a => a.id === settings.aiAgentId) ?? null;
   },

   workspaceContext (uid) {
      const workspace = useWorkspacesStore().getWorkspace(uid);
      const stored = useConnectionsStore().getConnectionByUid(uid);
      if (!workspace || !stored) return null;

      const tab = workspace.tabs.find(t => t.uid === workspace.selectedTab);
      return {
         connection: { uid, name: useConnectionsStore().getConnectionName(uid), client: stored.client, ai: stored.ai },
         engine: workspace.client ?? stored.client,
         version: workspace.version ? `${workspace.version.name} ${workspace.version.number}`.trim() : '',
         schema: workspace.breadcrumbs?.schema ?? null,
         tab: tab?.type === 'query'
            ? { uid: tab.uid, name: tab.elementName || 'Query', content: tab.content ?? '' }
            : null
      };
   }
};
