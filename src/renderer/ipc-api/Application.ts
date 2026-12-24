import { ShortcutRecord } from 'common/shortcuts';
import { ipcRenderer, OpenDialogOptions, OpenDialogReturnValue, SaveDialogOptions, SaveDialogReturnValue } from 'electron';

import { unproxify } from '../libs/unproxify';

export default class {
   static showOpenDialog (options: OpenDialogOptions): Promise<OpenDialogReturnValue> {
      return ipcRenderer.invoke('show-open-dialog', unproxify(options));
   }

   static showSaveDialog (options: SaveDialogOptions): Promise<SaveDialogReturnValue> {
      return ipcRenderer.invoke('show-save-dialog', unproxify(options));
   }

   /** Opens the folder of the file, with the file selected, in front of the app */
   static showItemInFolder (file: string): Promise<void> {
      return ipcRenderer.invoke('show-item-in-folder', file);
   }

   static getDownloadPathDirectory (): Promise<string> {
      return ipcRenderer.invoke('get-download-dir-path');
   }

   static reloadShortcuts () {
      return ipcRenderer.invoke('reload-shortcuts');
   }

   static updateShortcuts (shortcuts: ShortcutRecord[]) {
      return ipcRenderer.invoke('update-shortcuts', unproxify(shortcuts));
   }

   static runShortcutEvent (event: string) {
      return ipcRenderer.invoke('run-shortcut-event', event);
   }

   static restoreDefaultShortcuts () {
      return ipcRenderer.invoke('resotre-default-shortcuts');
   }

   static unregisterShortcuts () {
      return ipcRenderer.invoke('unregister-shortcuts');
   }

   /** Deletes every data of Antares and restarts it */
   static clearAppData (): Promise<{ status: 'success' | 'error'; response?: string }> {
      return ipcRenderer.invoke('clear-app-data');
   }

   static readFile (params: {filePath: string; encoding: string}): Promise<string> {
      return ipcRenderer.invoke('read-file', params);
   }

   static writeFile (path: string, content: unknown): Promise<{ status: 'success' | 'error'; response?: string }> {
      return ipcRenderer.invoke('write-file', path, content);
   }
}
