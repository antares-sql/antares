/**
 * Helpers shared by the Playwright suites that drive the packaged app (tests/packaged, tests/release).
 */
import * as fs from 'fs';
import * as path from 'path';
import { _electron as electron, ElectronApplication, Page } from 'playwright';

const ROOT = path.resolve(__dirname, '..', '..');

/** Executable produced by `electron-builder --dir` for the current platform (ANTARES_PACKAGED_APP overrides it) */
export function findPackagedApp (): string {
   if (process.env.ANTARES_PACKAGED_APP) return process.env.ANTARES_PACKAGED_APP;

   const build = path.join(ROOT, 'build');
   const candidates = {
      win32: ['win-unpacked/Antares.exe', 'win-arm64-unpacked/Antares.exe'],
      linux: ['linux-unpacked/antares', 'linux-arm64-unpacked/antares'],
      darwin: ['mac-arm64/Antares.app/Contents/MacOS/Antares', 'mac/Antares.app/Contents/MacOS/Antares']
   }[process.platform as 'win32' | 'linux' | 'darwin'] ?? [];

   const found = candidates.map(c => path.join(build, c)).find(c => fs.existsSync(c));
   if (!found) throw new Error(`Packaged app not found in ${build}: run "npm run test:packaged"`);
   return found;
}

/** Environment for a launched app: ELECTRON_RUN_AS_NODE (set by VS Code terminals) would start Electron as Node */
export function cleanEnv (): NodeJS.ProcessEnv {
   return Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE'));
}

/**
 * Launches the packaged app on its own profile: no stored connections of the user, and no conflict with the
 * single instance lock of an open Antares. Resolves once the main window has rendered.
 * ANTARES_TEST_COMPILED=<folder> runs a compiled app (dist) instead of the packaged one.
 */
export async function launchPackaged (profileDir: string): Promise<{ app: ElectronApplication; page: Page }> {
   const compiled = process.env.ANTARES_TEST_COMPILED;
   const app = await electron.launch({
      executablePath: compiled ? undefined : findPackagedApp(),
      args: [...(compiled ? [path.resolve(ROOT, compiled, 'main.js')] : []), `--user-data-dir=${profileDir}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
      env: cleanEnv() as Record<string, string>
   });
   const page = await app.firstWindow();
   await page.waitForLoadState('load');
   await page.locator('#wrapper').waitFor({ state: 'visible', timeout: 30000 });
   return { app, page };
}

/** Calls an IPC handler from the renderer, as the ipc-api classes do */
export function invoke (page: Page, channel: string, params: unknown): Promise<{ status: string; response: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
   return page.evaluate(async ({ channel, params }) => {
      return require('electron').ipcRenderer.invoke(channel, params);
   }, { channel, params });
}

/**
 * Runs `fn(pinia stores map, arg)` inside the renderer. `fn` is serialized: it can't use anything from its
 * closure, only its arguments and the renderer globals (`require` included).
 */
export function withStores<T, A = undefined> (page: Page, fn: (stores: Map<string, any>, arg: A) => T | Promise<T>, arg?: A): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
   return page.evaluate(([src, arg]) => {
      const stores = (document.querySelector('#app') as any).__vue_app__.config.globalProperties.$pinia._s; // eslint-disable-line @typescript-eslint/no-explicit-any
      // eslint-disable-next-line no-new-func
      return new Function('stores', 'arg', `return (${src})(stores, arg)`)(stores, arg);
   }, [fn.toString(), arg] as const) as Promise<T>;
}

/** Whole content of an electron-store file of the profile, read from the renderer with the app's own electron-store */
export function rendererStore (page: Page, name: string, options: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
   return page.evaluate(({ name, options }) => {
      const Store = require('electron-store');
      return JSON.parse(JSON.stringify(new (Store.default ?? Store)({ name, ...options }).store));
   }, { name, options });
}

/** Closes the open modals (e.g. the changelog shown at the first start of a version) with Escape, as a user does */
export async function closeModals (page: Page): Promise<void> {
   for (let i = 0; i < 5; i++) {
      if (!await page.locator('.modal.active >> visible=true').count()) return;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
   }
   if (await page.locator('.modal.active >> visible=true').count()) throw new Error('A modal is still open after pressing Escape');
}

/** Selects the connection's workspace and presses Connect, as a user does; resolves once connected */
export async function connectFromUi (page: Page, uid: string): Promise<void> {
   await closeModals(page);
   await withStores(page, (stores, uid) => stores.get('workspaces').selectWorkspace(uid), uid);
   await page.locator('#connection-connect >> visible=true').first().click({ timeout: 20000 });
   let status: string;
   for (let i = 0; i < 120; i++) {
      status = await withStores(page, (stores, uid) => stores.get('workspaces').getWorkspace(uid)?.connectionStatus, uid);
      if (status === 'connected' || status === 'failed') break;
      // First connection to an SSH server (versions with known hosts): trust it, as the user would
      const trust = page.locator('.modal.active:has(.ssh-host-key) .modal-footer .btn-primary >> visible=true');
      if (await trust.count()) await trust.first().click();
      await page.waitForTimeout(500);
   }
   if (status !== 'connected') throw new Error(`Connection ${uid}: ${status}`);
}
