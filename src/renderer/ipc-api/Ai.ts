import { AiAgentConfig, AiSessionEvent } from 'common/interfaces/ai';
import { ConnectionParams, IpcResponse } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';

import { unproxify } from '../libs/unproxify';

/** AI agent sessions (prototype: main registers these channels only with ANTARES_AI=1) */
export default class {
   static prompt (params: { workspaceUid: string; agent: AiAgentConfig; connection: ConnectionParams; schema: string | null; text: string }): Promise<IpcResponse<{ stopReason: string }>> {
      return ipcRenderer.invoke('ai-prompt', unproxify(params));
   }

   static cancel (workspaceUid: string): Promise<IpcResponse> {
      return ipcRenderer.invoke('ai-cancel', workspaceUid);
   }

   static stop (workspaceUid: string): Promise<IpcResponse> {
      return ipcRenderer.invoke('ai-stop', workspaceUid);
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
