import { AiAgentConfig, AiPromptBlock, AiSessionEvent, AiTabRequest, AiTabResponse } from 'common/interfaces/ai';
import { ConnectionParams, IpcResponse } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';

import { unproxify } from '../libs/unproxify';

/** AI agent sessions (main refuses prompts while the `ai_enabled` setting is off) */
export default class {
   static prompt (params: { workspaceUid: string; agent: AiAgentConfig; connection: ConnectionParams; schema: string | null; prompt: AiPromptBlock[] }): Promise<IpcResponse<{ stopReason: string }>> {
      return ipcRenderer.invoke('ai-prompt', unproxify(params));
   }

   static cancel (workspaceUid: string): Promise<IpcResponse> {
      return ipcRenderer.invoke('ai-cancel', workspaceUid);
   }

   static stop (workspaceUid: string): Promise<IpcResponse> {
      return ipcRenderer.invoke('ai-stop', workspaceUid);
   }

   /** Starts an agent without a prompt: `{ ok, info }` or `{ ok: false, code, message }` */
   static testAgent (agent: AiAgentConfig): Promise<IpcResponse> {
      return ipcRenderer.invoke('ai-test-agent', unproxify(agent));
   }

   /** Models installed on an Ollama server */
   static listModels (endpoint: string): Promise<IpcResponse<string[]>> {
      return ipcRenderer.invoke('ai-list-models', endpoint);
   }

   /** Tables and views of a connection, for the tables excluded from the agent */
   static listTables (connection: ConnectionParams): Promise<IpcResponse<{ schema: string; name: string; type: 'table' | 'view' }[]>> {
      return ipcRenderer.invoke('ai-list-tables', unproxify(connection));
   }

   static stopAll (): Promise<IpcResponse> {
      return ipcRenderer.invoke('ai-stop-all');
   }

   /** Requests of the agent's MCP tools on the query tabs; returns the unsubscribe function */
   static onTabRequest (cb: (request: AiTabRequest) => void): () => void {
      const listener = (_: unknown, request: AiTabRequest) => cb(request);
      ipcRenderer.on('ai-tab-request', listener);
      return () => {
         ipcRenderer.removeListener('ai-tab-request', listener);
      };
   }

   static respondTab (response: AiTabResponse): Promise<IpcResponse> {
      return ipcRenderer.invoke('ai-tab-response', unproxify(response));
   }

   /** Subscribes to session events; returns the unsubscribe function */
   static onEvent (cb: (event: AiSessionEvent) => void): () => void {
      const listener = (_: unknown, event: AiSessionEvent) => cb(event);
      ipcRenderer.on('ai-session-event', listener);
      return () => {
         ipcRenderer.removeListener('ai-session-event', listener);
      };
   }
}
