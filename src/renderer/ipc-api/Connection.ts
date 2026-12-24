import { ClientCode, ConnectionParams, IpcResponse, SshHostPreview } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';

import { unproxify } from '../libs/unproxify';

export default class {
   static makeTest (params: ConnectionParams & { connString?: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('test-connection', unproxify(params));
   }

   static connect (params: ConnectionParams & { connString?: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('connect', unproxify(params));
   }

   static abortConnection (uid: string): void {
      ipcRenderer.send('abort-connection', uid);
   }

   static checkConnection (uid: string): Promise<boolean> {
      return ipcRenderer.invoke('check-connection', uid);
   }

   static disconnect (uid: string): Promise<void> {
      return ipcRenderer.invoke('disconnect', uid);
   }

   /** Creates an empty database file; the response is `exists` when the file is already there (left as it is) */
   static createDatabaseFile (params: { client: ClientCode; databasePath: string }): Promise<IpcResponse<'created' | 'exists'>> {
      return ipcRenderer.invoke('create-database-file', params);
   }

   /** Host aliases of ~/.ssh/config */
   static sshConfigHosts (): Promise<IpcResponse<string[]>> {
      return ipcRenderer.invoke('ssh-config-hosts');
   }

   /** What the SSH host of a connection resolves to with ~/.ssh/config (host, jump hosts, keys) */
   static sshConfigPreview (params: Pick<ConnectionParams, 'sshHost' | 'sshUser' | 'sshPort' | 'sshKey'>): Promise<IpcResponse<SshHostPreview>> {
      return ipcRenderer.invoke('ssh-config-preview', unproxify(params));
   }

   /** Answer to an `ssh-host-key-request` of main: true trusts the SSH server's key */
   static answerHostKey (requestId: string, trusted: boolean): Promise<IpcResponse> {
      return ipcRenderer.invoke('ssh-host-key-response', { requestId, trusted });
   }
}
