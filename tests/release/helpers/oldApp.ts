/**
 * Previous releases of Antares (their portable Windows build, downloaded by scripts/releaseCheck/previousVersions.js),
 * launched on a temp profile and driven over CDP.
 *
 * The portable exe extracts the app to %TEMP% and starts it forwarding the command line switches, so
 * `--user-data-dir` and `--remote-debugging-port` reach the real app. Quitting the app ends the wrapper too.
 */
import { ChildProcess, execFileSync, spawn } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { Browser, chromium, Page } from 'playwright';

import { cleanEnv } from '../../helpers/electronApp';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PREVIOUS_FILE = path.join(ROOT, 'build', 'previous', 'previous.json');
const PORT_BASE = +(process.env.ANTARES_RELEASE_PORT_BASE || 9441);

export type PreviousLabel = 'stable' | 'beta';

export interface PreviousVersion {
   label: PreviousLabel;
   version: string;
   exe: string;
}

export interface OldApp {
   page: Page;
   /** Quits like a user does (localStorage and stores flushed to disk) and waits until the profile is free */
   quit: () => Promise<void>;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Old apps of this worker still running: killed by killOldApps() when a test is aborted (timeout) mid-way */
const running = new Set<ChildProcess>();

/** Previous releases with a portable build on this machine; empty off Windows or before the download script ran */
export function previousVersions (): PreviousVersion[] {
   if (!fs.existsSync(PREVIOUS_FILE)) return [];
   const data = JSON.parse(fs.readFileSync(PREVIOUS_FILE, 'utf-8'));
   return (['stable', 'beta'] as PreviousLabel[])
      .filter(label => data[label]?.exe && fs.existsSync(data[label].exe))
      .map(label => ({ label, version: data[label].version, exe: data[label].exe }));
}

function cdpAnswers (port: number): Promise<boolean> {
   return new Promise(resolve => {
      const req = http.get(`http://127.0.0.1:${port}/json/version`, res => {
         res.resume();
         resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.setTimeout(1000, () => {
         req.destroy();
         resolve(false);
      });
   });
}

function killTree (child: ChildProcess) {
   try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
      else child.kill('SIGKILL');
   }
   catch {}
}

/** Kills the old apps left running by an aborted test, so that the next run finds its ports free */
export function killOldApps (): void {
   for (const child of running) killTree(child);
   running.clear();
}

/** Launches a previous release on `profileDir`; resolves once its main window has rendered */
export async function launchOld (previous: PreviousVersion, profileDir: string): Promise<OldApp> {
   const port = PORT_BASE + (previous.label === 'stable' ? 0 : 1);
   if (await cdpAnswers(port)) throw new Error(`Port ${port} is busy: another app is still running on it`);

   fs.mkdirSync(profileDir, { recursive: true });
   const logFile = fs.openSync(`${profileDir}.log`, 'a');
   const child = spawn(previous.exe, [`--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`], {
      env: cleanEnv(),
      stdio: ['ignore', logFile, logFile]
   });
   let exited = false;
   running.add(child);
   child.once('exit', () => {
      exited = true;
      running.delete(child);
   });

   let browser: Browser;
   try {
      for (let i = 0; i < 120 && !await cdpAnswers(port); i++) {
         if (exited) throw new Error(`Antares ${previous.version} exited at startup (log: ${profileDir}.log)`);
         await sleep(500);
      }
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      let page: Page;
      for (let i = 0; i < 60 && !page; i++) {
         page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().endsWith('index.html'));
         if (!page) await sleep(500);
      }
      if (!page) throw new Error(`Main window of Antares ${previous.version} not found`);
      await page.waitForLoadState('load');

      // Seeding writes to the profile: never let it reach the user's real one
      const userData = await page.evaluate(() => require('@electron/remote').app.getPath('userData'));
      if (path.resolve(userData).toLowerCase() !== path.resolve(profileDir).toLowerCase())
         throw new Error(`Antares ${previous.version} ignored --user-data-dir: it uses ${userData}`);

      await page.locator('#wrapper').waitFor({ state: 'visible', timeout: 60000 });

      const quit = async () => {
         await page.evaluate(() => {
            setTimeout(() => require('@electron/remote').app.quit(), 50);
         }).catch((): null => null);
         await browser.close().catch((): null => null);

         const lockFile = path.join(profileDir, 'lockfile');
         for (let i = 0; i < 60; i++) {
            if (exited && !await cdpAnswers(port) && !fs.existsSync(lockFile)) return;
            await sleep(500);
         }
         killTree(child);
         throw new Error(`Antares ${previous.version} didn't quit within 30 s: killed, its profile may be incomplete`);
      };

      return { page, quit };
   }
   catch (err) {
      await browser?.close().catch((): null => null);
      killTree(child);
      throw err;
   }
   finally {
      fs.closeSync(logFile);
   }
}
