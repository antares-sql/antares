import { AiSessionEvent } from 'common/interfaces/ai';
import { app, BrowserWindow, ipcMain } from 'electron';
import Store from 'electron-store';

import { AgentSessionManager } from '../libs/ai/AgentSessionManager';
import { electronHelpEnvironment } from '../libs/ai/helpEnvironment';
import { createTabBridge } from '../libs/ai/tabBridge';
import { DatabaseClient } from '../libs/db/core/contracts';
import { registerSshKnownHosts } from '../libs/misc/sshKnownHosts';
import { taskRegistry } from '../libs/tasks/TaskRegistry';
import ai from './ai';
import application from './application';
import connection from './connection';
import database from './database';
import functions from './functions';
import routines from './routines';
import schedulers from './schedulers';
import schema from './schema';
import sequences from './sequences';
import tables from './tables';
import tasks from './tasks';
import triggers from './triggers';
import updates from './updates';
import users from './users';
import userTypes from './userTypes';
import views from './views';

const connections: Record<string, DatabaseClient> = {};
const settingsStore = new Store({ name: 'settings' });

/** AI agents: no process or listener exists until the first prompt, which requires the `ai_enabled` setting */
function registerAi () {
   const send = (channel: string, payload: unknown) => {
      for (const window of BrowserWindow.getAllWindows())
         window.webContents.send(channel, payload);
   };
   const tabs = createTabBridge(request => send('ai-tab-request', request));
   const manager = new AgentSessionManager({
      connections,
      isEnabled: () => settingsStore.get('ai_enabled', true) === true,
      tabs,
      help: electronHelpEnvironment(),
      emit: (event: AiSessionEvent) => {
         for (const window of BrowserWindow.getAllWindows())
            window.webContents.send('ai-session-event', event);
      }
   });
   ai(manager, ipcMain, tabs, connections);

   // Agent processes must not outlive the app
   let stopped = false;
   app.on('before-quit', event => {
      // Nothing to wait for: don't delay the quit (e.g. autoUpdater.quitAndInstall)
      if (stopped || !manager.hasSessions) return;
      event.preventDefault();
      stopped = true;
      manager.stopAll().finally(() => app.quit());
   });

   return manager;
}

/** Every change of a background task reaches the windows: their store mirrors the registry */
function registerTasks () {
   const send = (channel: string, payload: unknown) => {
      for (const window of BrowserWindow.getAllWindows())
         window.webContents.send(channel, payload);
   };
   taskRegistry.onChange(task => send('task-update', task));
   taskRegistry.onRemove(id => send('task-removed', id));
   tasks();
}

export default () => {
   registerSshKnownHosts();
   registerTasks();
   const aiManager = registerAi();

   connection(connections, ipcMain, uid => {
      aiManager.stop(uid).catch((): void => undefined);
   });
   tables(connections);
   views(connections);
   triggers(connections);
   routines(connections);
   functions(connections);
   schedulers(connections);
   database(connections);
   schema(connections);
   users(connections);
   userTypes(connections);
   sequences(connections);
   updates();
   application();
};
