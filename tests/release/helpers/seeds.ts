/**
 * Data of a "real user" profile, created inside a previous release through its own code (Pinia store actions,
 * IPC handlers, its electron-store), so that encryption, key and file formats are those of that release.
 * Only data without a store action (saved AI chats, command palette usage) is written with the old app's own
 * electron-store, in the format of that release.
 */
import { getDebugConnections } from 'common/libs/testConnections';
import * as fs from 'fs';
import * as path from 'path';
import { Page } from 'playwright';

import { connectFromUi as connect, invoke, withStores } from '../../helpers/electronApp';

export type Variant = 'stable-editor-theme' | 'stable-default-theme' | 'beta';

/** Profiles seeded with each previous release: two for the stable (the editor theme migration has two outcomes) */
export function variantsFor (label: 'stable' | 'beta'): Variant[] {
   return label === 'stable' ? ['stable-editor-theme', 'stable-default-theme'] : ['beta'];
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Features of a previous release, detected from its stores and window rather than from its version number */
export interface Features {
   /** "Show table size" is a global setting (later moved to each MySQL/MariaDB connection) */
   globalShowTableSize: boolean;
   /** The editor theme is a separate setting (later part of the app theme) */
   editorThemeSetting: boolean;
   /** Installable themes */
   themes: boolean;
   /** AI agents and saved chats */
   ai: boolean;
   /** Command palette in the title bar */
   palette: boolean;
   /** SQL Server connections */
   sqlserver: boolean;
}

/** What the previous release holds, read back from it: the reference the new build is compared against */
export interface Snapshot {
   version: string;
   variant: Variant;
   /** What the previous release has, detected in it: decides which data is seeded and which checks apply */
   features: Features;
   /** Decrypted by the old app */
   connections: Json[];
   connectionsOrder: Json[];
   /** Plain electron-store files after the old app quit, by store name (settings, shortcuts, history, notes, tabs...) */
   files: Record<string, Json>;
}

/** Uids of the seeded connections, by role */
export const SEED_UIDS = {
   mysql: 'RCMYSQL',
   maria: 'RCMARIA',
   pg: 'RCPG',
   pgSsh: 'RCPGSSH',
   firebird: 'RCFIREBIRD',
   sqlserver: 'RCMSSQL',
   sqlite: 'RCSQLITE'
};

export const SEED_VALUES = {
   folderName: 'Release check',
   folderColor: '#E36209',
   locale: 'it-IT',
   pageSize: 321,
   editorFontSize: 'large',
   marker: 'release-check',
   note: 'Release check note: keep me',
   shortcutEvent: 'run-or-reload',
   shortcutKeys: ['F9'],
   theme: { schemaVersion: 1, id: 'release-check', name: 'Release check', appearance: 'light', tags: ['test'] },
   agent: { id: 'rc-agent', name: 'Release check agent', command: 'node', args: ['agent.mjs'], env: { RC: '1' } },
   paletteItem: 'app:settings'
};

/** Plain (not encrypted) electron-store files compared after the upgrade */
export const PLAIN_STORES = ['settings', 'shortcuts', 'history', 'notes', 'tabs', 'themes', 'ai-chats', 'command-palette'];

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** The docker test connections under release-check uids, plus a SQLite one on `sqliteFile` */
function seedConnections (features: Features, sqliteFile: string): Json[] {
   const debug = getDebugConnections().filter(c => !c.uid.includes('LEGACY'));
   const byClient = (client: string, ssh: boolean) => debug.find(c => c.client === client && !!c.ssh === ssh && !c.databasePath);
   const pick = (uid: string, conn: Json, name: string) => conn ? { ...conn, uid, name } : null;

   const list = [
      pick(SEED_UIDS.mysql, byClient('mysql', false), 'RC MySQL'),
      pick(SEED_UIDS.maria, byClient('maria', false), 'RC MariaDB'),
      pick(SEED_UIDS.pg, byClient('pg', false), 'RC PostgreSQL'),
      pick(SEED_UIDS.pgSsh, byClient('pg', true), 'RC PostgreSQL SSH'),
      pick(SEED_UIDS.firebird, byClient('firebird', false), 'RC Firebird'),
      ...(features.sqlserver ? [pick(SEED_UIDS.sqlserver, byClient('mssql', false), 'RC SQL Server')] : []),
      { ...byClient('mysql', false), uid: SEED_UIDS.sqlite, name: 'RC SQLite', client: 'sqlite', databasePath: sqliteFile, host: '', port: null as number, user: '', password: '', database: undefined as string }
   ];
   const missing = list.findIndex(c => !c);
   if (missing >= 0) throw new Error(`Test connection #${missing} not found in getDebugConnections()`);
   return list.map(c => {
      const conn = JSON.parse(JSON.stringify(c));
      // Per connection option of newer versions: a release with the global setting never wrote it
      if (features.globalShowTableSize) delete conn.showTableSize;
      return conn;
   });
}

async function detectFeatures (page: Page): Promise<Features> {
   return page.evaluate(() => {
      const stores = (document.querySelector('#app') as any).__vue_app__.config.globalProperties.$pinia._s; // eslint-disable-line @typescript-eslint/no-explicit-any
      const settings = stores.get('settings');
      let sqlserver = false;
      try {
         // The renderer bundle has no client list: the main bundle does if the engine exists
         const fs = require('fs');
         const path = require('path');
         const main = path.join(require('@electron/remote').app.getAppPath(), 'dist', 'main.js');
         sqlserver = /\bmssql\b/.test(fs.readFileSync(main, 'utf-8'));
      }
      catch {}
      return {
         globalShowTableSize: typeof settings.changeShowTableSize === 'function',
         editorThemeSetting: typeof settings.changeEditorTheme === 'function',
         themes: stores.has('themes'),
         ai: typeof settings.saveAiAgents === 'function',
         palette: !!document.querySelector('.titlebar-search-text'),
         sqlserver
      };
   });
}

/** Opens a query tab that runs `query` on its own: the old app saves it in the history and in the restored tabs */
async function runQueryTab (page: Page, uid: string, query: string) {
   await withStores(page, (stores, { uid, query }) => {
      stores.get('workspaces').newTab({ uid, type: 'query', content: query, autorun: true });
   }, { uid, query });
   for (let i = 0; i < 60; i++) {
      const saved = await withStores(page, (stores, { uid, query }) =>
         (stores.get('history').history[uid] ?? []).some((h: { sql: string }) => h.sql?.includes(query)), { uid, query });
      if (saved) return;
      await sleep(500);
   }
   throw new Error(`The old app didn't save "${query}" in the history of ${uid}`);
}

/**
 * Seeds the profile of the running old app. Returns the connections as the old app decrypts them;
 * the plain stores are read with readPlainStores() once the app has quit.
 */
export async function seedProfile (page: Page, variant: Variant, sqliteFile: string): Promise<Pick<Snapshot, 'features' | 'connections' | 'connectionsOrder'>> {
   fs.writeFileSync(sqliteFile, ''); // The SQLite client opens existing files only; an empty file is an empty database
   const features = await detectFeatures(page);
   const connections = seedConnections(features, sqliteFile);

   // Connections, a colored folder with two of them
   await withStores(page, (stores, { connections, folder }) => {
      const store = stores.get('connections');
      for (const conn of connections) store.addConnection(conn);
      store.addFolder({ connections: folder.members });
      const created = store.connectionsOrder.find((el: { isFolder: boolean; connections: string[] }) => el.isFolder && el.connections.includes(folder.members[0]));
      store.updateConnectionOrder({ ...JSON.parse(JSON.stringify(created)), name: folder.name, color: folder.color });
   }, { connections, folder: { members: [SEED_UIDS.mysql, SEED_UIDS.maria], name: SEED_VALUES.folderName, color: SEED_VALUES.folderColor } });

   // Settings different from the defaults
   await withStores(page, (stores, { variant, features, values }) => {
      const settings = stores.get('settings');
      settings.changeLocale(values.locale);
      settings.changePageSize(values.pageSize);
      settings.changeEditorFontSize(values.editorFontSize);
      settings.changeRestoreTabs(true);
      settings.changeLineWrap(true);
      if (features.globalShowTableSize) settings.changeShowTableSize(true);
      if (features.editorThemeSetting) {
         settings.changeApplicationTheme('dark');
         settings.changeEditorTheme(variant === 'stable-editor-theme' ? 'monokai' : 'twilight');
      }
   }, { variant, features, values: SEED_VALUES });

   // A custom shortcut, saved by the main process as the settings modal does
   const shortcuts = await withStores(page, stores => JSON.parse(JSON.stringify(stores.get('settings').shortcuts)));
   const target = shortcuts.find((s: Json) => s.event === SEED_VALUES.shortcutEvent);
   if (!target) throw new Error(`Shortcut ${SEED_VALUES.shortcutEvent} not found in the old app`);
   target.keys = SEED_VALUES.shortcutKeys;
   const saved = await invoke(page, 'update-shortcuts', shortcuts);
   if (saved && saved.status === 'error') throw new Error(`update-shortcuts: ${JSON.stringify(saved.response)}`);

   // Real use: queries on MySQL and SQLite (history + restored tabs), a table in the SQLite file
   await connect(page, SEED_UIDS.mysql);
   await runQueryTab(page, SEED_UIDS.mysql, `SELECT '${SEED_VALUES.marker}' AS marker`);
   await connect(page, SEED_UIDS.sqlite);
   const table = await invoke(page, 'raw-query', {
      uid: SEED_UIDS.sqlite,
      schema: 'main',
      query: 'CREATE TABLE "fruits" ("id" INTEGER PRIMARY KEY, "name" TEXT NOT NULL);\nINSERT INTO "fruits" ("id", "name") VALUES (1, \'apple\'), (2, \'pear\');'
   });
   if (table.status !== 'success') throw new Error(`SQLite seed: ${JSON.stringify(table.response)}`);
   await runQueryTab(page, SEED_UIDS.sqlite, 'SELECT COUNT(*) AS fruits FROM fruits');
   await connect(page, SEED_UIDS.pgSsh);

   // A note bound to the MySQL connection
   await withStores(page, (stores, { uid, text }) => {
      stores.get('scratchpad').addNote({ uid: 'N:RCNOTE', cUid: uid, isArchived: false, type: 'note', note: text, date: new Date() });
   }, { uid: SEED_UIDS.mysql, text: SEED_VALUES.note });

   if (features.themes) {
      await withStores(page, (stores, values) => {
         stores.get('themes').installTheme(values.theme);
         stores.get('settings').changeApplicationTheme(values.theme.id);
      }, SEED_VALUES);
   }
   if (features.ai) {
      await withStores(page, (stores, values) => {
         const settings = stores.get('settings');
         settings.saveAiAgents([values.agent]);
         settings.changeAiAgent(values.agent.id);
         settings.changeAiSaveChats(true);
      }, SEED_VALUES);
   }

   // No store action writes these two: the old app's electron-store, in its own format (chatHistory.ts, usageStore.ts)
   if (features.ai || features.palette) {
      await page.evaluate(({ values, uid, features }) => {
         const Store = require('electron-store');
         const StoreClass = Store.default ?? Store;
         const now = Date.now();
         if (features.ai) {
            new StoreClass({ name: 'ai-chats' }).set('chats', [{
               id: 'rc-chat',
               connectionUid: uid,
               agentId: values.agent.id,
               agentName: values.agent.name,
               title: 'Release check chat',
               createdAt: now,
               updatedAt: now,
               items: [{ id: 1, kind: 'user', text: 'Release check chat' }]
            }]);
         }
         if (features.palette)
            new StoreClass({ name: 'command-palette' }).set('usage', { [values.paletteItem]: { count: 3, lastUsed: now } });
      }, { values: SEED_VALUES, uid: SEED_UIDS.mysql, features });
   }

   const stored = await withStores(page, stores => {
      const store = stores.get('connections');
      return JSON.parse(JSON.stringify({ connections: store.connections, connectionsOrder: store.connectionsOrder }));
   });
   return { features, ...stored };
}

/** The plain electron-store files of a profile, as they are on disk (missing files are skipped) */
export function readPlainStores (profileDir: string): Record<string, Json> {
   const files: Record<string, Json> = {};
   for (const name of PLAIN_STORES) {
      const file = path.join(profileDir, `${name}.json`);
      if (fs.existsSync(file)) files[name] = JSON.parse(fs.readFileSync(file, 'utf-8'));
   }
   return files;
}
