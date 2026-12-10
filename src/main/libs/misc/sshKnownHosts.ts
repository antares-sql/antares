import { BrowserWindow, ipcMain } from 'electron';
import Store from 'electron-store';

import { createHandle, IpcMainLike } from '../../ipc-handlers/handle';
import { createHostKeyPromptBridge, createHostKeyVerifier, setHostKeyVerifier } from '../db/core/sshHostKeys';

/** Fingerprints trusted by the user, by `[host]:port` (one map: host names contain dots, which electron-store reads as paths) */
const store = new Store({ name: 'known_hosts' });
const hosts = () => store.get('hosts', {}) as Record<string, string>;

const liveWindows = () => BrowserWindow.getAllWindows().filter(window => !window.isDestroyed());

/**
 * Checks the host key of every SSH tunnel opened by main against the trusted ones.
 * New or changed keys are confirmed by the user in the renderer (`ssh-host-key-request`), so the dialog is localized.
 */
export function registerSshKnownHosts (ipc: IpcMainLike = ipcMain) {
   const bridge = createHostKeyPromptBridge({
      send: request => {
         const windows = liveWindows();
         for (const window of windows) window.webContents.send('ssh-host-key-request', request);
         return windows.length > 0;
      },
      onExpire: requestId => {
         for (const window of liveWindows()) window.webContents.send('ssh-host-key-expired', requestId);
      }
   });

   createHandle(ipc)('ssh-host-key-response', ({ requestId, trusted }: { requestId: string; trusted: boolean }) => {
      bridge.respond(requestId, trusted);
   });

   setHostKeyVerifier(createHostKeyVerifier({
      store: {
         get: id => hosts()[id],
         set: (id, fingerprint) => store.set('hosts', { ...hosts(), [id]: fingerprint })
      },
      ask: bridge.ask
   }));
}
