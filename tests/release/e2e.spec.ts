/**
 * End-to-end check of the packaged app (npm run test:packaged) on every engine of the docker test DBs
 * (npm run test:db:up): database drivers loaded from app.asar, export/import worker threads, real UI.
 *
 * The SQL builders (CREATE/ALTER TABLE...) are pinned by the unit snapshots and the integration tests:
 * here DDL is plain SQL, the point is the packaged app end to end.
 * Known unfixed bugs: test.fail() with a link to the issue.
 */
import { expect, test } from '@playwright/test';
import { DEBUG_CONNECTION_PREFIX } from 'common/libs/testConnections';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ElectronApplication, Page } from 'playwright';

import { closeModals, connectFromUi, invoke, launchPackaged, withStores } from '../helpers/electronApp';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Engine {
   name: string;
   /** Uid of the debug connection (connections.applyDebugConnections), set at runtime for SQLite */
   uid: string;
   schema: string;
   quote: (name: string) => string;
   /** SELECT returning 42 in a column `answer` */
   answer: string;
}

const TABLE = 'release_check_e2e';
const dq = (name: string) => `"${name}"`;

const ENGINES: Engine[] = [
   { name: 'MySQL', uid: `${DEBUG_CONNECTION_PREFIX}MYSQL`, schema: 'antares_test', quote: n => `\`${n}\``, answer: 'SELECT 41 + 1 AS answer' },
   { name: 'MariaDB', uid: `${DEBUG_CONNECTION_PREFIX}MARIA`, schema: 'antares_test', quote: n => `\`${n}\``, answer: 'SELECT 41 + 1 AS answer' },
   { name: 'PostgreSQL', uid: `${DEBUG_CONNECTION_PREFIX}PG`, schema: 'public', quote: dq, answer: 'SELECT 41 + 1 AS answer' },
   { name: 'PostgreSQL over SSH', uid: `${DEBUG_CONNECTION_PREFIX}PGSSH`, schema: 'public', quote: dq, answer: 'SELECT 41 + 1 AS answer' },
   { name: 'Firebird', uid: `${DEBUG_CONNECTION_PREFIX}FIREBIRD`, schema: 'antares_test', quote: dq, answer: 'SELECT 41 + 1 AS answer FROM RDB$DATABASE' },
   { name: 'SQL Server', uid: `${DEBUG_CONNECTION_PREFIX}MSSQL`, schema: 'dbo', quote: n => `[${n}]`, answer: 'SELECT 41 + 1 AS answer' },
   { name: 'SQLite', uid: 'RCE2ESQLITE', schema: 'main', quote: dq, answer: 'SELECT 41 + 1 AS answer' },
   { name: 'DuckDB', uid: 'RCE2EDUCKDB', schema: 'main', quote: dq, answer: 'SELECT 41 + 1 AS answer' }
];

let tmpDir: string;
let app: ElectronApplication;
let page: Page;

/** Adds the docker test connections and the ones to new SQLite and DuckDB files in `folder` */
async function seedConnections (folder: string) {
   const files = { sqlite: path.join(folder, 'release check.db'), duckdb: path.join(folder, 'release check.duckdb') };
   for (const [client, databasePath] of Object.entries(files)) {
      const created = await invoke(page, 'create-database-file', { client, databasePath });
      expect(created.status, JSON.stringify(created.response)).toBe('success');
   }
   await withStores(page, (stores, files) => {
      const connections = stores.get('connections');
      connections.applyDebugConnections();
      const local = { host: '', port: null as number, user: '', password: '', ask: false, readonly: false, singleConnectionMode: false, ssl: false, untrustedConnection: false, ssh: false };
      connections.addConnection({ uid: 'RCE2ESQLITE', name: 'Release check SQLite', client: 'sqlite', databasePath: files.sqlite, ...local });
      connections.addConnection({ uid: 'RCE2EDUCKDB', name: 'Release check DuckDB', client: 'duckdb', databasePath: files.duckdb, ...local });
   }, files);
}

async function query (uid: string, schema: string, sql: string) {
   const result = await invoke(page, 'raw-query', { uid, schema, query: sql });
   expect(result.status, `${sql}\n${JSON.stringify(result.response)}`).toBe('success');
   return [].concat(result.response);
}

async function countRows (engine: Engine) {
   const results = await query(engine.uid, engine.schema, `SELECT COUNT(*) AS n FROM ${engine.quote(TABLE)}`);
   return Number(Object.values(results[0].rows[0])[0]);
}

/** Connects from the UI unless already connected (tests of a group can run alone) */
async function ensureConnected (uid: string) {
   const status = await withStores(page, (stores, uid) => stores.get('workspaces').getWorkspace(uid)?.connectionStatus, uid);
   if (status !== 'connected') await connectFromUi(page, uid);
}

/** Types a query in a new tab and runs it with the Run button, as a user does; returns the results text */
async function runInNewTab (uid: string, sql: string): Promise<string> {
   await closeModals(page);
   await withStores(page, (stores, uid) => {
      stores.get('workspaces').selectWorkspace(uid);
      stores.get('workspaces').newTab({ uid, type: 'query' });
   }, uid);
   const editor = page.locator('.cm-content >> visible=true').first();
   await editor.click();
   await page.keyboard.type(sql);
   await page.keyboard.press('Escape'); // closes the autocomplete popup
   await page.locator('.workspace-query-buttons .btn-primary:not(.cancellable) >> visible=true').first().click();
   const results = page.locator('.workspace-query-results >> visible=true').first();
   await expect(results).toContainText('42', { timeout: 30000 });
   return results.innerText();
}

test.beforeAll(async () => {
   tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-e2e-'));
   ({ app, page } = await launchPackaged(path.join(tmpDir, 'profile')));
   await closeModals(page);
   await seedConnections(tmpDir);
});

test.afterAll(async () => {
   await app?.close();
   if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

for (const engine of ENGINES) {
   test.describe(engine.name, () => {
      test.describe.configure({ mode: 'serial', timeout: 180000 });
      const t = engine.quote(TABLE);

      test.afterAll(async () => {
         await invoke(page, 'raw-query', { uid: engine.uid, schema: engine.schema, query: `DROP TABLE ${t}` }).catch((): null => null);
         await invoke(page, 'disconnect', engine.uid).catch((): null => null);
      });

      test('connects from the UI', async () => {
         await connectFromUi(page, engine.uid);
      });

      test('runs a query in a tab', async () => {
         const text = await runInNewTab(engine.uid, engine.answer);
         expect(text.toLowerCase()).toContain('answer');
      });

      test('creates, alters, edits and drops a table', async () => {
         await invoke(page, 'raw-query', { uid: engine.uid, schema: engine.schema, query: `DROP TABLE ${t}` }); // leftovers of an aborted run
         await query(engine.uid, engine.schema, `CREATE TABLE ${t} (${engine.quote('id')} INTEGER NOT NULL PRIMARY KEY, ${engine.quote('name')} VARCHAR(50))`);
         await query(engine.uid, engine.schema, `INSERT INTO ${t} (${engine.quote('id')}, ${engine.quote('name')}) VALUES (1, 'original')`);

         const columns = await invoke(page, 'get-table-columns', { uid: engine.uid, schema: engine.schema, table: TABLE });
         expect(columns.status, JSON.stringify(columns.response)).toBe('success');
         const idColumn = columns.response.find((c: Json) => c.name.toLowerCase() === 'id');
         const nameColumn = columns.response.find((c: Json) => c.name.toLowerCase() === 'name');

         // Cell edit, as the data grid does it
         const edit = await invoke(page, 'update-table-rows', {
            uid: engine.uid,
            schema: engine.schema,
            table: TABLE,
            primary: idColumn.name,
            rows: [{
               orgRow: { [idColumn.name]: 1, [nameColumn.name]: 'original' },
               cells: [{ field: nameColumn.name, type: nameColumn.type, content: 'edited' }]
            }]
         });
         expect(edit.status, JSON.stringify(edit.response)).toBe('success');

         const data = await invoke(page, 'get-table-data', { uid: engine.uid, schema: engine.schema, table: TABLE, limit: 100, page: 1, sortParams: {}, where: null });
         expect(data.status, JSON.stringify(data.response)).toBe('success');
         expect(JSON.stringify(data.response)).toContain('edited');

         await query(engine.uid, engine.schema, `ALTER TABLE ${t} ADD ${engine.quote('note')} VARCHAR(20)`);
         const altered = await invoke(page, 'get-table-columns', { uid: engine.uid, schema: engine.schema, table: TABLE });
         expect(altered.response.map((c: Json) => c.name.toLowerCase())).toContain('note');
      });

      test('exports and reimports a dump', async () => {
         const outputFile = path.join(tmpDir, `${engine.uid}.sql`);
         const exported = await invoke(page, 'export', {
            uid: engine.uid,
            type: await withStores(page, (stores, uid) => stores.get('workspaces').getWorkspace(uid).client, engine.uid),
            schema: engine.schema,
            outputFile,
            overwrite: true,
            outputFormat: 'sql',
            sqlInsertAfter: 250,
            sqlInsertDivider: 'bytes',
            includes: {},
            tables: [{ table: TABLE, includeStructure: true, includeContent: true, includeDropStatement: true }]
         });
         expect(exported.status, JSON.stringify(exported.response)).toBe('success');
         expect(fs.readFileSync(outputFile, 'utf-8')).toContain('edited');

         await query(engine.uid, engine.schema, `DROP TABLE ${t}`);
         const imported = await invoke(page, 'import-sql', {
            uid: engine.uid,
            type: await withStores(page, (stores, uid) => stores.get('workspaces').getWorkspace(uid).client, engine.uid),
            schema: engine.schema,
            file: outputFile
         });
         expect(imported.status, JSON.stringify(imported.response)).toBe('success');
         expect(await countRows(engine)).toBe(1);

         await query(engine.uid, engine.schema, `DROP TABLE ${t}`);
      });
   });
}

test.describe('SQLite file with spaces and accents', () => {
   test.describe.configure({ timeout: 60000 });

   test('opens, writes and reads back', async () => {
      const file = path.join(tmpDir, 'release check àèé ñ.db');
      fs.writeFileSync(file, '');
      await withStores(page, (stores, file) => {
         stores.get('connections').addConnection({
            uid: 'RCE2EACCENTS',
            name: 'SQLite accents',
            client: 'sqlite',
            databasePath: file,
            host: '',
            port: null,
            user: '',
            password: '',
            ask: false,
            readonly: false,
            singleConnectionMode: false,
            ssl: false,
            untrustedConnection: false,
            ssh: false
         });
      }, file);
      await connectFromUi(page, 'RCE2EACCENTS');
      await query('RCE2EACCENTS', 'main', 'CREATE TABLE "t" ("v" TEXT); INSERT INTO "t" VALUES (\'àè\');');
      const rows = await query('RCE2EACCENTS', 'main', 'SELECT "v" FROM "t"');
      expect(rows[0].rows[0].v ?? Object.values(rows[0].rows[0])[0]).toBe('àè');
      expect(fs.statSync(file).size).toBeGreaterThan(0);
   });
});

test.describe('app', () => {
   test.describe.configure({ mode: 'serial', timeout: 120000 });

   test('theme switch applies', async () => {
      const background = () => page.evaluate(() => getComputedStyle(document.querySelector('#wrapper')).backgroundColor);
      await withStores(page, stores => stores.get('settings').changeApplicationTheme('dark'));
      await page.waitForTimeout(300);
      const dark = await background();
      await withStores(page, stores => stores.get('settings').changeApplicationTheme('light'));
      await page.waitForTimeout(300);
      expect(await background()).not.toBe(dark);
   });

   test('command palette opens and runs a command', async () => {
      await closeModals(page);
      await page.locator('.titlebar-search-text >> visible=true').first().click();
      const input = page.locator('.command-palette-input >> visible=true');
      await expect(input).toBeVisible();
      await input.fill('settings');
      await page.keyboard.press('Enter');
      await expect(page.locator('#settings.modal.active')).toBeVisible();
      await closeModals(page);
   });

   test('split tabs', async () => {
      const uid = 'RCE2ESQLITE';
      await ensureConnected(uid);
      const tab = await withStores(page, (stores, uid) => {
         const workspaces = stores.get('workspaces');
         workspaces.selectWorkspace(uid);
         workspaces.newTab({ uid, type: 'query' });
         workspaces.newTab({ uid, type: 'query' });
         return workspaces.getWorkspace(uid).tabs.at(-1).uid;
      }, uid);
      await withStores(page, (stores, { uid, tab }) => stores.get('workspaces').moveTabToGroup({ uid, tab, group: 1 }), { uid, tab });
      await expect(page.locator('.workspace-groups-resizer >> visible=true')).toHaveCount(1);
   });

   test('settings and tabs persist across restarts', async () => {
      const uid = 'RCE2ESQLITE';
      await withStores(page, stores => {
         const settings = stores.get('settings');
         settings.changePageSize(555);
         settings.changeRestoreTabs(true);
      });
      await withStores(page, (stores, uid) => {
         stores.get('workspaces').newTab({ uid, type: 'query', content: 'SELECT \'restored tab\'' });
      }, uid);

      await app.close();
      ({ app, page } = await launchPackaged(path.join(tmpDir, 'profile')));
      await closeModals(page);

      expect(await withStores(page, stores => stores.get('settings').dataTabLimit)).toBe(555);
      await connectFromUi(page, uid);
      const contents = await withStores(page, (stores, uid) => stores.get('workspaces').getWorkspace(uid).tabs.map((t: { content: string }) => t.content), uid);
      expect(contents).toContain('SELECT \'restored tab\'');
   });
});
