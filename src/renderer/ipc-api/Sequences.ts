import { AlterSequenceParams, IpcResponse, SequenceDetails } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';

import { unproxify } from '../libs/unproxify';

export default class {
   static getSequenceInformations (params: { uid: string; schema: string; sequence: string }): Promise<IpcResponse<SequenceDetails>> {
      return ipcRenderer.invoke('get-sequence-informations', unproxify(params));
   }

   static createSequence (params: { uid: string; sequence: SequenceDetails }): Promise<IpcResponse> {
      return ipcRenderer.invoke('create-sequence', unproxify(params));
   }

   static alterSequence (params: AlterSequenceParams & { uid: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('alter-sequence', unproxify(params));
   }

   static dropSequence (params: { uid: string; schema: string; sequence: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('drop-sequence', unproxify(params));
   }
}
