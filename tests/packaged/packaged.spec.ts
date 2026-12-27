/**
 * Smoke tests of the packaged app (electron-builder output), the only place where bugs of the bundles
 * show up: modules that webpack leaves external but electron-builder doesn't ship (devDependencies),
 * modules missing inside a worker thread (`electron`), paths that differ inside app.asar.
 *
 *   npm run test:packaged        # compile + electron-builder --dir + these tests
 *   npm run test:packaged-dry    # these tests only, against the last build
 *
 * ANTARES_PACKAGED_APP overrides the path of the packaged executable.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ElectronApplication, Page } from 'playwright';

import { invoke as invokeIn, launchPackaged } from '../helpers/electronApp';

let tmpDir: string;
let electronApp: ElectronApplication;
let appWindow: Page;

test.beforeAll(async () => {
   tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-packaged-'));
   ({ app: electronApp, page: appWindow } = await launchPackaged(path.join(tmpDir, 'profile')));
});

test.afterAll(async () => {
   await electronApp?.close();
   if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('runs as packaged app from app.asar', async () => {
   const { isPackaged, appPath } = await electronApp.evaluate(({ app }) => ({
      isPackaged: app.isPackaged,
      appPath: app.getAppPath()
   }));

   expect(isPackaged).toBe(true);
   expect(appPath).toMatch(/app\.asar$/);
});

test('main window renders', async () => {
   await expect(appWindow.locator('#wrapper')).toBeVisible({ timeout: 30000 });
   await expect(appWindow.locator('#settingbar')).toBeVisible();
});

/**
 * Every `require()` left in the bundles must resolve in the packaged app, from the thread that runs it:
 * webpack treats all dependencies and devDependencies as externals, but devDependencies aren't shipped.
 * `electron` is skipped: it is built in for the main thread and absent in workers, where it is covered by
 * the export/import tests below (only guarded, lazy requires of it are allowed there).
 */
test('external modules of the bundles resolve', async () => {
   const unresolved = await electronApp.evaluate(async ({ app }) => {
      const nodeRequire = process.mainModule.require;
      const fs = nodeRequire('fs');
      const path = nodeRequire('path');
      const { createRequire } = nodeRequire('module');
      const { Worker } = nodeRequire('worker_threads');

      const externalsOf = (file: string) => {
         const source: string = fs.readFileSync(file, 'utf-8');
         const names = [...source.matchAll(/\brequire\("([^"]+)"\)/g)].map(m => m[1]);
         return [...new Set(names)].filter(name => name !== 'electron' && !name.startsWith('node:'));
      };
      const dist = path.join(app.getAppPath(), 'dist');
      const missing: string[] = [];

      // Main bundle: resolved from the main thread
      const mainFile = path.join(dist, 'main.js');
      const mainRequire = createRequire(mainFile);
      for (const name of externalsOf(mainFile)) {
         try {
            mainRequire.resolve(name);
         }
         catch {
            missing.push(`main.js → ${name}`);
         }
      }

      // Worker bundles: resolved from a worker thread, as at runtime
      for (const bundle of ['exporter.js', 'importer.js', 'copier.js']) {
         const file = path.join(dist, bundle);
         const result: string[] = await new Promise((resolve, reject) => {
            const worker = new Worker(`
               const { parentPort, workerData } = require('worker_threads');
               const { createRequire } = require('module');
               const req = createRequire(workerData.file);
               parentPort.postMessage(workerData.names.filter(name => {
                  try { req.resolve(name); return false; }
                  catch { return true; }
               }));
            `, { eval: true, workerData: { file, names: externalsOf(file) } });
            worker.once('message', resolve);
            worker.once('error', reject);
         });
         missing.push(...result.map(name => `${bundle} → ${name}`));
      }

      return missing;
   });

   expect(unresolved).toEqual([]);
});

/** Calls an IPC handler from the renderer, as the ipc-api classes do */
function invoke (channel: string, params: unknown) {
   return invokeIn(appWindow, channel, params);
}

test.describe('SQLite import and export (worker threads)', () => {
   const uid = 'PACKAGEDTEST';

   test.beforeAll(async () => {
      // The client opens existing files only; an empty file is a valid empty database
      const databasePath = path.join(tmpDir, 'packaged.db');
      fs.writeFileSync(databasePath, '');

      const result = await invoke('connect', {
         uid,
         client: 'sqlite',
         databasePath,
         host: '127.0.0.1',
         port: null,
         user: '',
         password: '',
         ask: false,
         readonly: false,
         singleConnectionMode: false,
         ssl: false,
         ssh: false
      });
      expect(result.status, JSON.stringify(result.response)).toBe('success');

      // Data for the export test, written from the main thread so that the two tests are independent
      const seed = await invoke('raw-query', {
         uid,
         schema: 'main',
         query: 'CREATE TABLE "fruits" ("id" INTEGER PRIMARY KEY, "name" TEXT NOT NULL);\n' +
            'INSERT INTO "fruits" ("id", "name") VALUES (1, \'apple\'), (2, \'pear\');'
      });
      expect(seed.status, JSON.stringify(seed.response)).toBe('success');
   });

   test.afterAll(async () => {
      await invoke('disconnect', uid).catch((): null => null);
   });

   /**
    * Native addons must be loaded from app.asar.unpacked: a `.node` left inside app.asar still loads,
    * because Electron extracts it to a temp file, but breaks where the temp dir is mounted `noexec`.
    */
   test('loads the SQLite native addon from app.asar.unpacked', async () => {
      const { prebuild, mapped } = await electronApp.evaluate(() => {
         const nodeRequire = process.mainModule.require;
         const fs = nodeRequire('fs');
         const path = nodeRequire('path');
         const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked');
         const prebuild = path.join(unpacked, 'node_modules', 'better-sqlite3', 'prebuilds', `${process.platform}-${process.arch}.node`);

         // Linux only: native libraries mapped by this process (the connect above loaded better-sqlite3)
         const mapped: string[] = process.platform === 'linux'
            ? [...new Set(fs.readFileSync('/proc/self/maps', 'utf-8')
               .split('\n')
               .map((line: string) => line.slice(line.indexOf('/')))
               .filter((file: string) => file.endsWith('.node')))] as string[]
            : null;

         return { prebuild: fs.existsSync(prebuild) ? prebuild : null, mapped };
      });

      expect(prebuild, 'better-sqlite3 prebuild missing from app.asar.unpacked').not.toBeNull();

      if (mapped) {
         expect(mapped.some(file => file.includes('better-sqlite3')), mapped.join('\n')).toBe(true);
         expect(mapped.filter(file => !file.includes('app.asar.unpacked'))).toEqual([]);
      }
   });

   test('imports a SQL file', async () => {
      const file = path.join(tmpDir, 'import.sql');
      fs.writeFileSync(file, [
         'CREATE TABLE "colors" ("id" INTEGER PRIMARY KEY, "name" TEXT NOT NULL);',
         'INSERT INTO "colors" ("id", "name") VALUES (1, \'red\'), (2, \'green\'), (3, \'blue\');'
      ].join('\n'));

      const result = await invoke('import-sql', { uid, type: 'sqlite', schema: 'main', file });
      expect(result.status, JSON.stringify(result.response)).toBe('success');

      const check = await invoke('raw-query', { uid, schema: 'main', query: 'SELECT COUNT(*) AS "n" FROM "colors"' });
      expect(check.status, JSON.stringify(check.response)).toBe('success');
      expect(JSON.stringify(check.response)).toMatch(/"n":3\b/);
   });

   test('exports the database to a SQL file', async () => {
      const outputFile = path.join(tmpDir, 'export.sql');

      const result = await invoke('export', {
         uid,
         type: 'sqlite',
         schema: 'main',
         outputFile,
         outputFormat: 'sql',
         sqlInsertAfter: 250,
         sqlInsertDivider: 'bytes',
         includes: {},
         tables: [{ table: 'fruits', includeStructure: true, includeContent: true, includeDropStatement: true }]
      });
      expect(result.status, JSON.stringify(result.response)).toBe('success');

      const dump = fs.readFileSync(outputFile, 'utf-8');
      expect(dump).toMatch(/CREATE TABLE "fruits"/);
      expect(dump).toMatch(/'apple'/);
      expect(dump).toMatch(/'pear'/);
   });
});

/** Its library is a package of its own for each platform, chosen when packaging (scripts/duckdbBindings.js) */
test('opens and exports a DuckDB database', async () => {
   const uid = 'PACKAGEDDUCKDB';
   const databasePath = path.join(tmpDir, 'packaged.duckdb');
   const outputFile = path.join(tmpDir, 'duckdb.sql');

   const bindings = await electronApp.evaluate(async ({ app }, file) => {
      const nodeRequire = process.mainModule.require;
      const fs = nodeRequire('fs');
      const path = nodeRequire('path');
      const { createRequire } = nodeRequire('module');
      const { DuckDBInstance } = createRequire(path.join(app.getAppPath(), 'dist/main.js'))('@duckdb/node-api');
      (await DuckDBInstance.create(file)).closeSync();
      return fs.readdirSync(path.join(process.resourcesPath, 'app.asar.unpacked/node_modules/@duckdb'))
         .filter((name: string) => name.startsWith('node-bindings-'));
   }, databasePath);
   expect(bindings).toEqual([`node-bindings-${process.platform}-${process.arch}`]);

   const connected = await invoke('connect', {
      uid, client: 'duckdb', databasePath, host: '127.0.0.1', port: null, user: '', password: '', ask: false, readonly: false, singleConnectionMode: false, ssl: false, ssh: false
   });
   expect(connected.status, JSON.stringify(connected.response)).toBe('success');

   try {
      const seed = await invoke('raw-query', { uid, schema: 'main', query: 'CREATE TABLE fruits AS SELECT 1 AS id, \'apple\' AS name' });
      expect(seed.status, JSON.stringify(seed.response)).toBe('success');

      const exported = await invoke('export', {
         uid,
         type: 'duckdb',
         schema: 'main',
         outputFile,
         outputFormat: 'sql',
         sqlInsertAfter: 250,
         sqlInsertDivider: 'bytes',
         includes: {},
         tables: [{ table: 'fruits', includeStructure: true, includeContent: true, includeDropStatement: true }]
      });
      expect(exported.status, JSON.stringify(exported.response)).toBe('success');
      expect(fs.readFileSync(outputFile, 'utf-8')).toMatch(/\(1, 'apple'\)/);
   }
   finally {
      await invoke('disconnect', uid);
   }
});
