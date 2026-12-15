import * as fs from 'fs';
import * as path from 'path';

/**
 * Files of the user data folder that hold the data of Antares (electron-store files, see `new Store({ name })`).
 * The logs stay: they help when something went wrong.
 */
export const APP_DATA_FILES = [
   'connections.json',
   'notes.json',
   'tabs.json',
   'history.json',
   'settings.json',
   'shortcuts.json',
   'themes.json',
   'ai-chats.json',
   'command-palette.json',
   'known_hosts.json',
   'window-state.json',
   // Key of the stored connections (the renderer keeps a copy in localStorage)
   'session'
];

/**
 * Exit code that asks scripts/devRunner.js to start Electron again: in development app.relaunch()
 * would start it without the dev server, which closes with the process that launched it
 */
export const DEV_RELAUNCH_EXIT_CODE = 75;

/** Deletes the data files of Antares from the user data folder, returns the deleted ones */
export const deleteAppDataFiles = (userDataPath: string): string[] => {
   const deleted: string[] = [];
   for (const file of APP_DATA_FILES) {
      const filePath = path.join(userDataPath, file);
      if (!fs.existsSync(filePath)) continue;
      fs.rmSync(filePath, { force: true });
      deleted.push(file);
   }
   return deleted;
};
