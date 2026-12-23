import * as remoteMain from '@electron/remote/main';
import { app, BrowserWindow, ipcMain, nativeImage, safeStorage } from 'electron';
import * as log from 'electron-log/main';
import Store from 'electron-store';
import * as windowStateKeeper from 'electron-window-state';
import * as path from 'path';

import ipcHandlers from './ipc-handlers';
import { OsMenu, ShortcutRegister } from './libs/ShortcutRegister';
import { guardWindowClose } from './libs/tasks/closeGuard';

Store.initRenderer();
log.errorHandler.startCatching();
const settingsStore = new Store({ name: 'settings' });

/** Colors of the Windows title bar overlay: sent by the renderer from the active theme, saved for the next start */
type TitleBarOverlayColors = { color: string; symbolColor: string; height?: number };
const isOverlayHeight = (value: unknown) => typeof value === 'number' && value >= 20 && value <= 60;
const isHexColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const getTitleBarOverlayColors = (): TitleBarOverlayColors => {
   const saved = settingsStore.get('titlebar_overlay') as TitleBarOverlayColors;
   if (isHexColor(saved?.color) && isHexColor(saved?.symbolColor))
      return { color: saved.color, symbolColor: saved.symbolColor, height: isOverlayHeight(saved.height) ? saved.height : 30 };
   return settingsStore.get('application_theme') === 'light'
      ? { color: '#fdfdfd', symbolColor: '#000000', height: 30 }
      : { color: '#3f3f3f', symbolColor: '#ffffff', height: 30 };
};
const isDevelopment = process.env.NODE_ENV !== 'production';
const isMacOS = process.platform === 'darwin';
const isLinux = process.platform === 'linux';
const isWindows = process.platform === 'win32';
const gotTheLock = app.requestSingleInstanceLock();

process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

// global reference to mainWindow (necessary to prevent window from being garbage collected)
let mainWindow: BrowserWindow;
let mainWindowState: windowStateKeeper.State;
/** Closing the main window while background tasks run asks first */
let closeGuard: ReturnType<typeof guardWindowClose>;

async function createMainWindow () {
   const icon: string = require('../renderer/images/logo-64.png');
   const window = new BrowserWindow({
      width: mainWindowState.width,
      height: mainWindowState.height,
      x: mainWindowState.x,
      y: mainWindowState.y,
      minWidth: 900,
      minHeight: 550,
      show: !isWindows,
      title: 'Antares SQL',
      icon: nativeImage.createFromDataURL(icon),
      webPreferences: {
         nodeIntegration: true,
         contextIsolation: false,
         devTools: isDevelopment,
         spellcheck: false
      },
      autoHideMenuBar: true,
      frame: !isLinux,
      titleBarStyle: 'hidden',
      titleBarOverlay: isWindows ? getTitleBarOverlayColors() : false,
      trafficLightPosition: isMacOS ? { x: 10, y: 8 } : undefined,
      backgroundColor: '#1d1d1d'
   });

   mainWindowState.manage(window);
   closeGuard = guardWindowClose(window);
   window.on('moved', saveWindowState);

   remoteMain.enable(window.webContents);

   try {
      if (isDevelopment)
         await window.loadURL(`http://localhost:${process.env.ANTARES_DEV_PORT || 9080}`);
      else {
         const indexPath = path.resolve(__dirname, 'index.html');
         await window.loadFile(indexPath);
      }
   }
   catch (err) {
      console.log(err);
   }

   // Zoom shortcuts change the interface text size: drop any page zoom left by older versions
   window.webContents.setZoomLevel(0);

   window.on('closed', () => {
      window.removeListener('moved', saveWindowState);
      mainWindow = null;
   });

   return window;
}

require('@electron/remote/main').initialize();

// Initialize ipcHandlers
ipcHandlers();

ipcMain.on('refresh-theme-settings', (_, colors: TitleBarOverlayColors) => {
   if (!isHexColor(colors?.color) || !isHexColor(colors?.symbolColor)) return;
   const overlay = { color: colors.color, symbolColor: colors.symbolColor, height: isOverlayHeight(colors.height) ? colors.height : 30 };
   settingsStore.set('titlebar_overlay', overlay);
   if (isWindows && mainWindow) mainWindow.setTitleBarOverlay(overlay);
});

// Confirmed by the user in the renderer: running background tasks are stopped
ipcMain.on('close-with-tasks', () => {
   closeGuard?.closeAnyway();
});

ipcMain.on('change-window-title', (_, title: string) => {
   if (mainWindow) mainWindow.setTitle(title);
});

// quit application when all windows are closed
app.on('window-all-closed', () => {
   // on macOS it is common for applications to stay open until the user explicitly quits
   if (!isMacOS) app.quit();
});

app.on('activate', async () => {
   // on macOS it is common to re-create a window even after all windows have been closed
   if (mainWindow === null)
      mainWindow = await createMainWindow();
});

// create main BrowserWindow when electron is ready
app.on('ready', async () => {
   if (!gotTheLock && !safeStorage.isEncryptionAvailable()) // Disable multiple instances if is not possible to share session keys
      app.quit();

   mainWindowState = windowStateKeeper({
      defaultWidth: 1024,
      defaultHeight: 800
   });

   mainWindow = await createMainWindow();
   createAppMenu();

   if (isWindows)
      mainWindow.show();

   // if (isDevelopment && !isWindows)
   //    mainWindow.webContents.openDevTools();

   process.on('uncaughtException', reportUnhandled);
   process.on('unhandledRejection', reportUnhandled);
});

app.on('browser-window-created', (event, window) => {
   if (isDevelopment) {
      const { antares } = require('../../package.json');
      const extensionPath = path.resolve(__dirname, `../../misc/${antares.devtoolsId}`);
      window.webContents.session.loadExtension(extensionPath, { allowFileAccess: true }).catch(console.error);
   }

   window.webContents.on('will-navigate', (e) => { // Prevent browser navigation
      e.preventDefault();
   });

   // No new windows: they would get Node integration like this one. Denied before they exist
   // (links meant for the browser are opened with shell.openExternal by the renderer)
   window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

function createAppMenu () {
   const menuTemplate: OsMenu = {
      darwin: [
         {
            label: app.name,
            submenu: [
               { role: 'about' },
               { type: 'separator' },
               {
                  label: 'Check for Updates...',
                  click: (_menuItem, win) => (win as BrowserWindow).webContents.send('open-updates-preferences')
               },
               {
                  label: 'Preferences',
                  click: (_menuItem, win) => (win as BrowserWindow).webContents.send('toggle-preferences'),
                  accelerator: 'CmdOrCtrl+,'
               },
               { type: 'separator' },
               { role: 'hide' },
               { role: 'hideOthers' },
               { type: 'separator' },
               { role: 'quit' }
            ]
         },
         {
            role: 'editMenu'
         },
         {
            role: 'windowMenu'
         }
      ]
   };

   const shortCutRegister = ShortcutRegister.getInstance({ mainWindow, menuTemplate, mode: 'local' });
   shortCutRegister.init();
}

/**
 * Shows an error nobody caught in the renderer. It must never throw: an exception inside the
 * uncaughtException handler would crash main (no window on macOS, window closing, error not cloneable)
 */
function reportUnhandled (error: unknown) {
   const errors = error instanceof AggregateError ? error.errors : [error];
   for (const e of errors) {
      try {
         if (mainWindow && !mainWindow.isDestroyed())
            mainWindow.webContents.send('unhandled-exception', e);
      }
      catch (_) {
         try {
            mainWindow.webContents.send('unhandled-exception', { message: String((e as Error)?.message ?? e) });
         }
         catch (__) {}
      }
   }
}

function saveWindowState () {
   mainWindowState.saveState(mainWindow);
}
