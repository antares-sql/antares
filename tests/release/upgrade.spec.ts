/**
 * Upgrade check: users must not lose data when they update.
 *
 * The latest published stable and beta (portable builds, see scripts/releaseCheck/previousVersions.js) create a
 * real profile through their own code; the packaged build of HEAD (npm run test:packaged) then opens the same
 * profile and must find everything, with the intended migrations applied, and still connect.
 * Profiles are kept in <tmp>/antares-release/<variant> for a look with the app driver.
 *
 * Never mark these tests as known failures: a data loss always blocks the release.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ElectronApplication, Page } from 'playwright';

import { connectFromUi, invoke, launchPackaged, withStores } from '../helpers/electronApp';
import { omit, pickKeys } from './helpers/expectations';
import { killOldApps, launchOld, previousVersions } from './helpers/oldApp';
import { readPlainStores, SEED_UIDS, SEED_VALUES, seedProfile, Snapshot, Variant, variantsFor } from './helpers/seeds';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const ROOT = path.join(os.tmpdir(), 'antares-release');
const versions = previousVersions();

/**
 * Settings keys the new build rewrites on purpose: electron-store migration bookkeeping, the last seen version
 * (changelog), the title bar colors (follow the theme) and the keys of the migrations checked one by one below.
 */
const REWRITTEN_SETTINGS = ['__internal__', 'cached_version', 'titlebar_overlay', 'show_table_size', 'application_theme'];

if (!versions.length) test.skip(true, 'No previous portable builds: run node scripts/releaseCheck/previousVersions.js (Windows only)');

interface NewState {
   storageError: unknown;
   connections: Json[];
   connectionsOrder: Json[];
   files: Record<string, Json>;
}

async function readNewState (page: Page, profileDir: string): Promise<NewState> {
   const stores = await withStores(page, stores => {
      const store = stores.get('connections');
      return JSON.parse(JSON.stringify({
         storageError: store.storageError,
         connections: store.connections,
         connectionsOrder: store.connectionsOrder
      }));
   });
   return { ...stores, files: readPlainStores(profileDir) };
}

/** The tabs as the new build saves them again: a restored tab never runs its query by itself (libs/restoredTabs.ts) */
const withoutAutorun = (tabs: Record<string, Json[]>) =>
   Object.fromEntries(Object.entries(tabs).map(([uid, list]) => [uid, list.map(tab => tab.autorun ? { ...tab, autorun: false } : tab)]));

/** Seeds a profile with a previous release, quits it and saves the snapshot next to the profile */
async function seedWithPrevious (previous: (typeof versions)[number], variant: Variant, profileDir: string): Promise<Snapshot> {
   fs.rmSync(path.dirname(profileDir), { recursive: true, force: true });
   fs.mkdirSync(path.dirname(profileDir), { recursive: true });

   const old = await launchOld(previous, profileDir);
   let seeded: Pick<Snapshot, 'features' | 'connections' | 'connectionsOrder'>;
   try {
      seeded = await seedProfile(old.page, variant, path.join(path.dirname(profileDir), 'release check.db'));
   }
   finally {
      await old.quit();
   }

   const snapshot: Snapshot = { version: previous.version, variant, ...seeded, files: readPlainStores(profileDir) };
   fs.writeFileSync(path.join(path.dirname(profileDir), 'snapshot.json'), JSON.stringify(snapshot, null, 2));
   return snapshot;
}

function expectSameData (state: NewState, snapshot: Snapshot) {
   expect(state.storageError, 'the saved connections could not be decrypted').toBeNull();
   expect(pickKeys(state.connections, snapshot.connections)).toEqual(snapshot.connections);
   expect(pickKeys(state.connectionsOrder, snapshot.connectionsOrder)).toEqual(snapshot.connectionsOrder);

   const settings = omit(snapshot.files.settings, REWRITTEN_SETTINGS);
   expect(pickKeys(state.files.settings, settings)).toEqual(settings);
}

for (const previous of versions) {
   for (const variant of variantsFor(previous.label)) {
      test.describe(`${previous.label} ${previous.version} → HEAD (${variant})`, () => {
         test.describe.configure({ mode: 'serial', timeout: 300000 });

         const profileDir = path.join(ROOT, variant, 'profile');
         let snapshot: Snapshot;
         let app: ElectronApplication;
         let page: Page;
         let state: NewState;

         test.beforeAll(async () => {
            test.setTimeout(300000);
            snapshot = await seedWithPrevious(previous, variant, profileDir);
            if (variant === 'stable-default-theme') // Untouched copy for the lost key tests
               fs.cpSync(profileDir, path.join(ROOT, variant, 'pristine'), { recursive: true });

            ({ app, page } = await launchPackaged(profileDir));
            state = await readNewState(page, profileDir);
         });

         test.afterAll(async () => {
            killOldApps(); // only if the seed was aborted
            await app?.close();
         });

         test('connections store opens without errors', () => {
            expect(state.storageError).toBeNull();
            expect(fs.existsSync(path.join(profileDir, 'connections.json.corrupt'))).toBe(false);
         });

         test('connections survive with passwords', () => {
            expect(state.connections.length).toBe(snapshot.connections.length);
            expect(pickKeys(state.connections, snapshot.connections)).toEqual(snapshot.connections);
            expect(snapshot.connections.find(c => c.uid === SEED_UIDS.mysql).password).toBeTruthy();
         });

         test('folders and order survive', () => {
            expect(pickKeys(state.connectionsOrder, snapshot.connectionsOrder)).toEqual(snapshot.connectionsOrder);
            const folder = state.connectionsOrder.find(el => el.isFolder);
            expect(folder).toMatchObject({ name: SEED_VALUES.folderName, color: SEED_VALUES.folderColor, connections: [SEED_UIDS.mysql, SEED_UIDS.maria] });
         });

         test('show table size moved to MySQL and MariaDB connections', () => {
            test.skip(!snapshot.features.globalShowTableSize, `${previous.version} has no global "show table size" setting`);
            expect(state.files.settings).not.toHaveProperty('show_table_size');
            for (const conn of state.connections) {
               if (['mysql', 'maria'].includes(conn.client)) expect(conn.showTableSize, conn.uid).toBe(true);
               else expect(conn.showTableSize, conn.uid).toBeUndefined();
            }
         });

         if (variant === 'stable-editor-theme') {
            test('editor theme migrated to an installed theme', () => {
               test.skip(!snapshot.features.editorThemeSetting, `${previous.version} has no separate editor theme setting`);
               const migrated = (state.files.themes?.installed ?? []).find((t: Json) => t.id === 'dark-monokai');
               expect(migrated).toMatchObject({ name: 'Dark + Monokai', appearance: 'dark' });
               expect(migrated.tags).toContain('migrated');
               expect(state.files.settings.application_theme).toBe('dark-monokai');
            });
         }

         if (variant === 'stable-default-theme') {
            test('default editor theme leaves the app theme alone', () => {
               test.skip(!snapshot.features.editorThemeSetting, `${previous.version} has no separate editor theme setting`);
               const migrated = (state.files.themes?.installed ?? []).filter((t: Json) => t.tags?.includes('migrated'));
               expect(migrated).toEqual([]);
               expect(state.files.settings.application_theme).toBe('dark');
            });
         }

         test('settings, shortcuts, history, notes and tabs survive', () => {
            const settings = omit(snapshot.files.settings, REWRITTEN_SETTINGS);
            expect.soft(pickKeys(state.files.settings, settings)).toEqual(settings);
            if (!snapshot.features.editorThemeSetting) // Not migrated: the theme the user picked
               expect.soft(state.files.settings.application_theme).toBe(snapshot.files.settings.application_theme);

            const custom = (state.files.shortcuts?.shortcuts ?? []).find((s: Json) => s.event === SEED_VALUES.shortcutEvent);
            expect.soft(custom?.keys).toEqual(SEED_VALUES.shortcutKeys);

            for (const name of ['history', 'notes', 'tabs']) {
               expect.soft(state.files[name], `${name}.json missing`).toBeTruthy();
               expect.soft(pickKeys(state.files[name], snapshot.files[name]), name).toEqual(snapshot.files[name]);
            }
         });

         test('themes, AI agents, saved chats and palette usage survive', () => {
            const { themes, ai, palette } = snapshot.features;
            test.skip(!themes && !ai && !palette, `${previous.version} has none of them`);
            const checked = [
               ...(themes ? [['themes', { installed: snapshot.files.themes.installed }]] : []),
               ...(ai ? [['ai-chats', snapshot.files['ai-chats']]] : []),
               ...(palette ? [['command-palette', snapshot.files['command-palette']]] : [])
            ] as [string, Json][];
            for (const [name, reference] of checked)
               expect.soft(pickKeys(state.files[name], reference), name).toEqual(reference);
            if (ai) {
               const settings = state.files.settings;
               expect.soft(settings.ai_agents).toEqual(snapshot.files.settings.ai_agents);
               expect.soft(settings.ai_agent).toBe(snapshot.files.settings.ai_agent);
            }
         });

         test('saved connections still connect', async () => {
            for (const uid of [SEED_UIDS.mysql, SEED_UIDS.pgSsh, SEED_UIDS.sqlite]) {
               await connectFromUi(page, uid);
               const query = uid === SEED_UIDS.sqlite ? 'SELECT COUNT(*) AS "n" FROM "fruits"' : 'SELECT 2 AS "n"';
               const result = await invoke(page, 'raw-query', { uid, schema: uid === SEED_UIDS.sqlite ? 'main' : undefined, query });
               expect(result.status, `${uid}: ${JSON.stringify(result.response)}`).toBe('success');
               const rows = [].concat(result.response)[0]?.rows ?? [];
               expect(Object.values(rows[0] ?? {}).map(Number), uid).toEqual([2]);
            }
         });

         test('the new build loads the data, not only keeps the files', async () => {
            // Loaded by the stores: a format the new build can't read would be dropped at the next write
            const loaded = await withStores(page, (stores, uids) => {
               const settings = stores.get('settings');
               const workspaces = stores.get('workspaces');
               const tabsOf = (uid: string) => (workspaces.getWorkspace(uid)?.tabs ?? []).map((t: { content: string }) => t.content);
               return JSON.parse(JSON.stringify({
                  settings: {
                     locale: settings.locale,
                     dataTabLimit: settings.dataTabLimit,
                     editorFontSize: settings.editorFontSize,
                     lineWrap: settings.lineWrap,
                     restoreTabs: settings.restoreTabs
                  },
                  aiAgents: (settings.aiAgents ?? []).map((a: { id: string }) => a.id),
                  tabs: { mysql: tabsOf(uids.mysql), sqlite: tabsOf(uids.sqlite) },
                  notes: stores.get('scratchpad').connectionNotes.map((n: { note: string }) => n.note),
                  history: (stores.get('history').history[uids.mysql] ?? []).map((h: { sql: string }) => h.sql),
                  themes: stores.has('themes') ? stores.get('themes').allThemes.map((t: { id: string }) => t.id) : []
               }));
            }, SEED_UIDS);

            expect.soft(loaded.settings).toEqual({
               locale: SEED_VALUES.locale,
               dataTabLimit: SEED_VALUES.pageSize,
               editorFontSize: SEED_VALUES.editorFontSize,
               lineWrap: true,
               restoreTabs: true
            });
            expect.soft(loaded.tabs.mysql, 'restored MySQL tab').toContain(`SELECT '${SEED_VALUES.marker}' AS marker`);
            expect.soft(loaded.tabs.sqlite, 'restored SQLite tab').toContain('SELECT COUNT(*) AS fruits FROM fruits');
            expect.soft(loaded.notes).toContain(SEED_VALUES.note);
            expect.soft(loaded.history).toContain(`SELECT '${SEED_VALUES.marker}' AS marker`);
            if (snapshot.features.themes) expect.soft(loaded.themes).toContain(SEED_VALUES.theme.id);
            if (variant === 'stable-editor-theme' && snapshot.features.editorThemeSetting) expect.soft(loaded.themes).toContain('dark-monokai');
            if (snapshot.features.ai) expect.soft(loaded.aiAgents).toContain(SEED_VALUES.agent.id);
         });

         test('rewrites both key copies', async () => {
            const [local, session] = await page.evaluate(() => [
               localStorage.getItem('key'),
               require('electron').ipcRenderer.sendSync('get-key')
            ]);
            expect(local).toBeTruthy();
            expect(session).toBe(local);
         });

         test('second start keeps everything', async () => {
            await app.close();
            ({ app, page } = await launchPackaged(profileDir));
            const again = await readNewState(page, profileDir);

            expectSameData(again, snapshot);
            // After a whole session of the new build (tabs restored, notes and history loaded) every store is still there
            for (const name of Object.keys(snapshot.files)) {
               if (name === 'settings' || name === 'shortcuts') continue; // compared above / customized record only
               const reference = name === 'themes'
                  ? { installed: snapshot.files.themes.installed }
                  : name === 'tabs' ? withoutAutorun(snapshot.files.tabs) : snapshot.files[name];
               expect.soft(pickKeys(again.files[name], reference), `${name} after a session`).toEqual(reference);
            }
            const ids = (again.files.themes?.installed ?? []).map((t: Json) => t.id);
            expect(new Set(ids).size, 'duplicated installed themes').toBe(ids.length);
            expect(again.files.settings.application_theme).toBe(state.files.settings.application_theme);
         });
      });
   }
}

const stable = versions.find(v => v.label === 'stable');

test.describe('lost key copy', () => {
   test.describe.configure({ timeout: 120000 });
   test.skip(!stable, 'No previous stable build');

   for (const [name, remove] of [['only the session store key', 'Local Storage'], ['only the localStorage key', 'session']]) {
      test(`opens with ${name}`, async () => {
         const variantDir = path.join(ROOT, 'stable-default-theme');
         const pristine = path.join(variantDir, 'pristine');
         test.skip(!fs.existsSync(pristine), 'Runs after the stable-default-theme upgrade, which seeds the profile');

         const snapshot: Snapshot = JSON.parse(fs.readFileSync(path.join(variantDir, 'snapshot.json'), 'utf-8'));
         const profileDir = path.join(variantDir, `lost-${remove.replace(/\s/g, '-').toLowerCase()}`);
         fs.rmSync(profileDir, { recursive: true, force: true });
         fs.cpSync(pristine, profileDir, { recursive: true });
         fs.rmSync(path.join(profileDir, remove), { recursive: true, force: true });

         const { app, page } = await launchPackaged(profileDir);
         try {
            const state = await readNewState(page, profileDir);
            expect(state.storageError).toBeNull();
            expect(pickKeys(state.connections, snapshot.connections)).toEqual(snapshot.connections);
         }
         finally {
            await app.close();
         }
      });
   }
});
