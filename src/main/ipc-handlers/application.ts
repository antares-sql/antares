import { FUNCTION_EVENTS, FunctionEvent } from 'common/shortcuts';
import { app, dialog, ipcMain, safeStorage, session, shell } from 'electron';
import Store from 'electron-store';
import * as fs from 'fs';

import { deleteAppDataFiles, DEV_RELAUNCH_EXIT_CODE } from '../libs/misc/appData';
import { textEncoding } from '../libs/misc/textEncoding';
import { validateSender } from '../libs/misc/validateSender';
import { ShortcutRegister } from '../libs/ShortcutRegister';
import { IpcMainLike } from './handle';

export default (ipc: IpcMainLike = ipcMain) => {
   ipc.on('close-app', (event) => {
      if (!validateSender(event.senderFrame)) {
         return {
            status: 'error',
            response: 'Unauthorized process'
         };
      }
      app.exit();
   });

   ipc.on('set-key', (event, key) => {
      const sessionStore = new Store({
         name: 'session',
         fileExtension: ''
      });

      if (safeStorage.isEncryptionAvailable()) {
         const encrypted = safeStorage.encryptString(key);
         sessionStore.set('key', encrypted);
      }
      else
         sessionStore.set('key', key);

      event.returnValue = true;
   });

   ipc.on('get-key', (event) => {
      const sessionStore = new Store({
         name: 'session',
         fileExtension: ''
      });

      if (safeStorage.isEncryptionAvailable()) {
         try {
            const encrypted = sessionStore.get('key') as string;
            const key = safeStorage.decryptString(Buffer.from(encrypted, 'utf-8'));
            event.returnValue = key;
            return;
         }
         catch {
            // Fall through to unencrypted fallback
         }
      }

      // Plain-text key saved when safeStorage is unavailable
      const key = sessionStore.get('key');
      event.returnValue = typeof key === 'string' && key ? key : false;
   });

   ipc.handle('show-open-dialog', (event, options) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      return dialog.showOpenDialog(options);
   });

   ipc.handle('show-save-dialog', (event, options) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      return dialog.showSaveDialog(options);
   });

   // From main, the process of the focused window: on Windows only that process can bring Explorer to the front
   ipc.handle('show-item-in-folder', (event, file: string) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      if (typeof file === 'string' && file) shell.showItemInFolder(file);
   });

   ipc.handle('get-download-dir-path', (event) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      return app.getPath('downloads');
   });

   ipc.handle('resotre-default-shortcuts', (event) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const shortCutRegister = ShortcutRegister.getInstance();
      shortCutRegister.restoreDefaults();
   });

   ipc.handle('reload-shortcuts', (event) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const shortCutRegister = ShortcutRegister.getInstance();
      shortCutRegister.reload();
   });

   ipc.handle('update-shortcuts', (event, shortcuts) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const shortCutRegister = ShortcutRegister.getInstance();
      shortCutRegister.updateShortcuts(shortcuts);
   });

   /** Shortcut events that run in the main process (full screen, zoom), launched from the command palette */
   ipc.handle('run-shortcut-event', (event, shortcutEvent: string) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      if (!FUNCTION_EVENTS.includes(shortcutEvent as FunctionEvent)) return { status: 'error', response: 'Unknown event' };
      ShortcutRegister.getInstance().runEvent(shortcutEvent, true);
   });

   ipc.handle('unregister-shortcuts', (event) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      const shortCutRegister = ShortcutRegister.getInstance();
      shortCutRegister.unregister();
   });

   ipc.handle('read-file', (event, { filePath, encoding }) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      try {
         const content = fs.readFileSync(filePath);
         const detected = textEncoding(content);
         if (detected === 'utf-8') return content.toString(encoding);
         // With its BOM, like the UTF-8 files that have one: a query saved to the file is still read as Unicode
         return new TextDecoder(detected, { ignoreBOM: true }).decode(content);
      }
      catch (error) {
         return { status: 'error', response: error.toString() };
      }
   });

   ipc.handle('write-file', (event, filePath, content) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      try {
         fs.writeFileSync(filePath, content, 'utf-8');
         return { status: 'success' };
      }
      catch (error) {
         return { status: 'error', response: error.toString() };
      }
   });

   /** Deletes every data of Antares (connections, notes, tabs, history, settings...) and restarts it */
   ipc.handle('clear-app-data', async (event) => {
      if (!validateSender(event.senderFrame)) return { status: 'error', response: 'Unauthorized process' };
      try {
         // localStorage holds the key of the stored connections and the opened folders
         await session.defaultSession.clearStorageData({ storages: ['localstorage', 'indexdb'] });
         deleteAppDataFiles(app.getPath('userData'));
      }
      catch (error) {
         return { status: 'error', response: error.toString() };
      }
      // Exit at once: nothing must write the stores again before the restart
      if (process.env.NODE_ENV !== 'production')
         app.exit(DEV_RELAUNCH_EXIT_CODE);
      else {
         app.relaunch();
         app.exit(0);
      }
      return { status: 'success' };
   });
};
