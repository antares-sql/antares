import { shortcuts as defaultShortcuts } from 'common/shortcuts';
import { app } from 'electron';

import { ShortcutRegister } from '../ShortcutRegister';
import { isFlatpak } from './acp/flatpakHost';
import { HelpEnvironment } from './mcp/help';

/** How the app was installed, as a bug report needs it */
const packaging = () => {
   if (isFlatpak()) return 'flatpak';
   if (process.env.SNAP) return 'snap';
   if (process.env.APPIMAGE) return 'appimage';
   if (process.windowsStore) return 'microsoft-store';
   return app.isPackaged ? 'installer' : 'development';
};

/**
 * The running app for get_app_help. Created before the app is ready, so everything is read lazily;
 * shortcuts are read at every call, so the user's changes apply at once.
 */
export const electronHelpEnvironment = (): HelpEnvironment => ({
   get appVersion () {
      return app.getVersion();
   },
   platform: process.platform,
   get packaging () {
      return packaging();
   },
   get logsPath () {
      return app.getPath('logs');
   },
   // With empty args getInstance never creates the register (nor throws before main.ts created it)
   shortcuts: () => ShortcutRegister.getInstance({})?.shortcuts ??
      defaultShortcuts.filter(s => s.os.includes(process.platform))
});
