import { AiTabAction, AiTabRequest, AiTabResponse } from 'common/interfaces/ai';
import * as crypto from 'crypto';

/*
 * MCP tools run in main, query tabs live in the renderer: tools send an `ai-tab-request`
 * and wait for the matching `ai-tab-response`.
 */

export interface TabBridge {
   request (workspaceUid: string, action: AiTabAction, timeoutMs?: number): Promise<unknown>;
   respond (response: AiTabResponse): void;
   /** Rejects the pending requests of a workspace (session stopped, workspace disconnected) */
   cancelAll (workspaceUid: string): void;
}

export const BRIDGE_TIMEOUT_MESSAGE = 'Antares did not answer in time: the workspace may be closed.';

interface Pending {
   workspaceUid: string;
   resolve (value: unknown): void;
   reject (err: Error): void;
   timer: ReturnType<typeof setTimeout>;
}

export function createTabBridge (send: (req: AiTabRequest) => void, timeoutMs = 15000): TabBridge {
   const pending = new Map<string, Pending>();

   const settle = (requestId: string) => {
      const entry = pending.get(requestId);
      if (!entry) return null;
      clearTimeout(entry.timer);
      pending.delete(requestId);
      return entry;
   };

   return {
      request (workspaceUid, action, requestTimeout = timeoutMs) {
         const requestId = crypto.randomUUID();
         return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
               settle(requestId)?.reject(new Error(BRIDGE_TIMEOUT_MESSAGE));
            }, requestTimeout);
            pending.set(requestId, { workspaceUid, resolve, reject, timer });
            try {
               send({ requestId, workspaceUid, request: action });
            }
            catch (err) {
               settle(requestId)?.reject(err as Error);
            }
         });
      },

      respond (response) {
         const entry = settle(response.requestId);
         if (!entry) return;
         if (response.ok) entry.resolve(response.result);
         // (no narrowing on `ok` without strictNullChecks)
         else entry.reject(new Error((response as { error: string }).error));
      },

      cancelAll (workspaceUid) {
         for (const [id, entry] of [...pending]) {
            if (entry.workspaceUid === workspaceUid)
               settle(id)?.reject(new Error('The AI session ended.'));
         }
      }
   };
}
