import { AiSessionEvent } from 'common/interfaces/ai';
import { app, BrowserWindow, ipcMain } from 'electron';

import { AgentSessionManager } from '../libs/ai/AgentSessionManager';
import { DatabaseClient } from '../libs/db/core/contracts';
import ai from './ai';
import application from './application';
import connection from './connection';
import database from './database';
import functions from './functions';
import routines from './routines';
import schedulers from './schedulers';
import schema from './schema';
import tables from './tables';
import triggers from './triggers';
import updates from './updates';
import users from './users';
import userTypes from './userTypes';
import views from './views';

const connections: Record<string, DatabaseClient> = {};

/** AI agents prototype: no handlers, processes or listeners unless ANTARES_AI=1 */
function registerAi () {
   const manager = new AgentSessionManager({
      connections,
      emit: (event: AiSessionEvent) => {
         for (const window of BrowserWindow.getAllWindows())
            window.webContents.send('ai-session-event', event);
      }
   });
   ai(manager);

   // Agent processes must not outlive the app
   let stopped = false;
   app.on('before-quit', event => {
      if (stopped) return;
      event.preventDefault();
      stopped = true;
      manager.stopAll().finally(() => app.quit());
   });

   return manager;
}

export default () => {
   const aiManager = process.env.ANTARES_AI === '1' ? registerAi() : null;

   connection(connections, ipcMain, uid => {
      aiManager?.stop(uid).catch((): void => undefined);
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
   updates();
   application();
};
