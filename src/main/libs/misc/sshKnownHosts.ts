import { BrowserWindow, dialog, MessageBoxOptions } from 'electron';
import Store from 'electron-store';

import { createHostKeyVerifier, HostKeyInfo, setHostKeyVerifier } from '../db/core/sshHostKeys';

/** Fingerprints trusted by the user, by `[host]:port` (one map: host names contain dots, which electron-store reads as paths) */
const store = new Store({ name: 'known_hosts' });
const hosts = () => store.get('hosts', {}) as Record<string, string>;

const prompt = (info: HostKeyInfo): MessageBoxOptions => {
   const server = `${info.host}:${info.port}`;
   return info.previous
      ? {
         type: 'warning',
         title: 'SSH host key changed',
         message: `The SSH host key of ${server} has changed`,
         detail: 'Someone could be intercepting the connection, or the server was reinstalled or reconfigured. ' +
            'Connect only if you know why the key changed.\n\n' +
            `Trusted key: ${info.previous}\nNew ${info.keyType} key: ${info.fingerprint}`,
         buttons: ['Cancel', 'Trust the new key and connect'],
         defaultId: 0,
         cancelId: 0,
         noLink: true
      }
      : {
         type: 'question',
         title: 'Unknown SSH server',
         message: `First connection to the SSH server ${server}`,
         detail: 'Its identity cannot be confirmed yet. If you can, check that the fingerprint matches the one of the server ' +
            '(ssh-keygen -lf on its host key). Once trusted, Antares warns you if the key changes.\n\n' +
            `${info.keyType} key fingerprint: ${info.fingerprint}`,
         buttons: ['Cancel', 'Trust and connect'],
         defaultId: 1,
         cancelId: 0,
         noLink: true
      };
};

/** Checks the host key of every SSH tunnel opened by main against the trusted ones, asking the user for new keys */
export function registerSshKnownHosts () {
   setHostKeyVerifier(createHostKeyVerifier({
      store: {
         get: id => hosts()[id],
         set: (id, fingerprint) => store.set('hosts', { ...hosts(), [id]: fingerprint })
      },
      ask: async info => {
         const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
         const options = prompt(info);
         const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
         return response === 1;
      }
   }));
}
