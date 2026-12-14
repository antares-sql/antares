import { defineStore } from 'pinia';

const logsSize = 1000;
/** A console resized below this height closes */
export const CONSOLE_CLOSE_HEIGHT = 30;

export type LogType = 'query' | 'debug'
export interface QueryLog {
   cUid: string;
   sql: string;
   date: Date;
}

export interface DebugLog {
   level: 'log' | 'info' | 'warn' | 'error' | string;
   process: 'renderer' | 'main' | 'worker';
   message: string;
   date: Date;
}

export const useConsoleStore = defineStore('console', {
   state: () => ({
      isConsoleOpen: false,
      queryLogs: [] as QueryLog[],
      debugLogs: [] as DebugLog[],
      selectedTab: 'query' as LogType,
      consoleHeight: 0
   }),
   getters: {
      getLogsByWorkspace: state => (uid: string) => state.queryLogs.filter(r => r.cUid === uid)
   },
   actions: {
      putLog (type: LogType, record: QueryLog | DebugLog) {
         if (type === 'query') {
            this.queryLogs.push(record);

            if (this.queryLogs.length > logsSize)
               this.queryLogs = this.queryLogs.slice(-logsSize);
         }
         else if (type === 'debug') {
            this.debugLogs.push(record);

            if (this.debugLogs.length > logsSize)
               this.debugLogs = this.debugLogs.slice(-logsSize);
         }
      },
      /** Empties the debug logs, or the query logs of the connection `cUid` */
      clearLogs (type: LogType, cUid?: string) {
         if (type === 'query')
            this.queryLogs = this.queryLogs.filter((r: QueryLog) => r.cUid !== cUid);
         else if (type === 'debug')
            this.debugLogs = [];
      },
      openConsole () {
         this.isConsoleOpen = true;
         this.consoleHeight = 250;
      },
      closeConsole () {
         this.isConsoleOpen = false;
         this.consoleHeight = 0;
      },
      resizeConsole (height: number) {
         if (height < CONSOLE_CLOSE_HEIGHT)
            this.closeConsole();
         else
            this.consoleHeight = height;
      },
      /** Height while the console is dragged: 0 previews it closed, it closes only on release (resizeConsole) */
      previewConsoleHeight (height: number) {
         this.consoleHeight = height < CONSOLE_CLOSE_HEIGHT ? 0 : height;
      },
      toggleConsole () {
         if (this.isConsoleOpen)
            this.closeConsole();
         else
            this.openConsole();
      }
   }
});
