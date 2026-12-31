import { IpcResponse } from 'common/interfaces/antares';
import { AttachDatabaseParams, AttachedDatabase } from 'common/interfaces/attachedDatabases';
import { LoadExtensionParams, SavedExtension, ServerExtension } from 'common/interfaces/extensions';
import { ipcRenderer } from 'electron';

import { unproxify } from '../libs/unproxify';

export default class {
   static getDatabases (params: string): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-databases', unproxify(params));
   }

   static createDatabase (params: { uid: string; name: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('create-database', unproxify(params));
   }

   static getAttachedDatabases (uid: string): Promise<IpcResponse<AttachedDatabase[]>> {
      return ipcRenderer.invoke('get-attached-databases', uid);
   }

   static attachDatabase (params: { uid: string } & AttachDatabaseParams): Promise<IpcResponse> {
      return ipcRenderer.invoke('attach-database', unproxify(params));
   }

   static detachDatabase (params: { uid: string; name: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('detach-database', unproxify(params));
   }

   static getExtensions (uid: string): Promise<IpcResponse<ServerExtension[]>> {
      return ipcRenderer.invoke('get-extensions', uid);
   }

   static loadExtension (params: { uid: string } & LoadExtensionParams): Promise<IpcResponse<SavedExtension>> {
      return ipcRenderer.invoke('load-extension', unproxify(params));
   }
}
