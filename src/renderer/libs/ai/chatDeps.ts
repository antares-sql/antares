import { AiAgentConfig, AiPromptBlock, AiSessionEvent } from 'common/interfaces/ai';
import { ConnectionParams, IpcResponse } from 'common/interfaces/antares';
import Store from 'electron-store';

import { i18n } from '@/i18n';
import Ai from '@/ipc-api/Ai';
import { announce } from '@/libs/a11y/announce';
import { AiSavedChat } from '@/libs/ai/chatHistory';
import { queryTabTitle } from '@/libs/ai/mentions';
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
   /** All the query tabs, for the ones mentioned with @ */
   queryTabs: { uid: string; name: string; content: string }[];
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
   /** Announces that the agent works on a tab (once per tab and turn) */
   announceWorking? (workspaceUid: string, tabUid: string): void;
   /** Saved chats (ai-chats.json) */
   loadChats (): AiSavedChat[];
   storeChats (chats: AiSavedChat[]): void;
   /** Setting "Save chat history" */
   saveHistory (): boolean;
}

let chatsFile: Store | null = null;
const chatsStore = () => (chatsFile ??= new Store({ name: 'ai-chats' }));

export const chatDeps: AiChatDeps = {
   prompt: params => Ai.prompt(params as never),
   cancel: uid => Ai.cancel(uid),
   stop: uid => Ai.stop(uid),
   onEvent: cb => Ai.onEvent(cb),
   announce,

   announceWorking (uid, tabUid) {
      const tab = useWorkspacesStore().getWorkspace(uid)?.tabs.find(t => t.uid === tabUid);
      if (tab) announce(i18n.global.t('ai.agentWorkingOn', { tab: tab.ai?.title || `Query #${tab.index}` }));
   },

   loadChats: () => chatsStore().get('chats', []) as AiSavedChat[],
   storeChats: chats => chatsStore().set('chats', chats),
   saveHistory: () => useSettingsStore().aiSaveChats,

   agent () {
      const settings = useSettingsStore();
      return settings.aiAgents.find(a => a.id === settings.aiAgentId) ?? null;
   },

   workspaceContext (uid) {
      const workspace = useWorkspacesStore().getWorkspace(uid);
      const stored = useConnectionsStore().getConnectionByUid(uid);
      if (!workspace || !stored) return null;

      const tab = workspace.tabs.find(t => t.uid === workspace.selectedTab);
      const queryTabs = workspace.tabs
         .filter(t => t.type === 'query')
         .map(t => ({ uid: t.uid, name: queryTabTitle(t), content: t.content ?? '' }));
      return {
         connection: { uid, name: useConnectionsStore().getConnectionName(uid), client: stored.client, ai: stored.ai },
         engine: workspace.client ?? stored.client,
         version: workspace.version ? `${workspace.version.name} ${workspace.version.number}`.trim() : '',
         // The agent doesn't know the attached databases
         schema: useWorkspacesStore().getAttachedDatabase(uid, workspace.breadcrumbs?.schema) ? null : workspace.breadcrumbs?.schema ?? null,
         tab: tab?.type === 'query'
            ? { uid: tab.uid, name: tab.elementName || 'Query', content: tab.content ?? '' }
            : null,
         queryTabs
      };
   }
};
