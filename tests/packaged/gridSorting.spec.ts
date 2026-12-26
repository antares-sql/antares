/**
 * Clicks on a column header while the previous sort is still loading (#617): none is lost, and the rows, the arrow of
 * the header and the last click always agree.
 *
 *   npm run compile && npx cross-env ANTARES_TEST_COMPILED=dist playwright test tests/packaged/gridSorting.spec.ts
 */
import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ElectronApplication, Page } from 'playwright';

import { closeModals, connectFromUi, invoke, launchPackaged, withStores } from '../helpers/electronApp';

const UID = 'GRIDSORT';
/** Every read of the rows takes this long: the second click of a double click always lands on a loading grid */
const DELAY = 700;

let tmpDir: string;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
   tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-sort-'));
   ({ app, page } = await launchPackaged(path.join(tmpDir, 'profile')));
   await closeModals(page);

   const databasePath = path.join(tmpDir, 'sort.db');
   fs.writeFileSync(databasePath, '');
   await withStores(page, (stores, { uid, databasePath }) => {
      stores.get('connections').addConnection({
         uid, name: 'Sort', client: 'sqlite', databasePath, host: '', port: null, user: '', password: '', ask: false, readonly: false, singleConnectionMode: false, ssl: false, untrustedConnection: false, ssh: false
      });
   }, { uid: UID, databasePath });
   await connectFromUi(page, UID);

   const seed = await invoke(page, 'raw-query', {
      uid: UID,
      schema: 'main',
      query: `CREATE TABLE "numbers" ("id" INTEGER PRIMARY KEY, "name" VARCHAR(50));
         INSERT INTO "numbers" VALUES (1, 'b'), (2, 'c'), (3, 'a');`
   });
   expect(seed.status, JSON.stringify(seed.response)).toBe('success');

   // Slower reads, counted
   await app.evaluate(({ ipcMain }, delay) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...args: unknown[]) => Promise<unknown>>;
      (global as any).sortReads = 0; // eslint-disable-line @typescript-eslint/no-explicit-any
      for (const channel of ['get-table-data', 'raw-query']) {
         const original = handlers.get(channel);
         handlers.set(channel, async (...args) => {
            (global as any).sortReads++; // eslint-disable-line @typescript-eslint/no-explicit-any
            await new Promise(resolve => setTimeout(resolve, delay));
            return original(...args);
         });
      }
   }, DELAY);
});

test.afterAll(async () => {
   await app?.close();
   if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test.beforeEach(async () => {
   await withStores(page, (stores, uid) => {
      const workspaces = stores.get('workspaces');
      for (const tab of [...workspaces.getWorkspace(uid).tabs]) workspaces.closeTab({ uid, tab: tab.uid });
   }, UID);
});

const openTable = async () => {
   await withStores(page, (stores, uid) => {
      stores.get('workspaces').newTab({ uid, schema: 'main', elementName: 'numbers', elementType: 'table', type: 'data' });
   }, UID);
   await expect.poll(names).toEqual(['b', 'c', 'a']);
};

const openQuery = async (content = 'SELECT * FROM numbers') => {
   await withStores(page, (stores, { uid, content }) => {
      stores.get('workspaces').newTab({ uid, type: 'query', content, schema: 'main', autorun: true });
   }, { uid: UID, content });
   await expect.poll(names).toEqual(['b', 'c', 'a']);
};

const names = () => page.locator('.workspace-query-results .tbody .tr >> visible=true')
   .evaluateAll(rows => rows.map(row => (row as HTMLElement).innerText.trim().split(/\s+/).pop()));

const nameHeader = () => page.locator('.workspace-query-results .th >> visible=true').filter({ hasText: 'name' });

/** Clicks where the header is, whatever covers it: like a user who clicks again without looking */
const clickHeader = async (clicks: number) => {
   const box = await nameHeader().locator('.table-column-name').boundingBox();
   for (let i = 0; i < clicks; i++) {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForTimeout(120);
   }
};

const reads = () => app.evaluate(() => (global as any).sortReads as number); // eslint-disable-line @typescript-eslint/no-explicit-any

for (const [tab, open] of [['table', openTable], ['query', openQuery]] as const) {
   test(`${tab} tab: two quick clicks sort in descending order`, async () => {
      await open();
      const before = await reads();
      await clickHeader(2);
      // The arrow answers at once, before the rows
      await expect(nameHeader()).toHaveAttribute('aria-sort', 'descending', { timeout: 200 });
      await expect.poll(names).toEqual(['c', 'b', 'a']);
      await page.waitForTimeout(DELAY * 1.5);
      expect(await names()).toEqual(['c', 'b', 'a']);
      expect(await reads() - before).toBe(2);
   });

   test(`${tab} tab: three quick clicks remove the sort`, async () => {
      await open();
      const before = await reads();
      await clickHeader(3);
      await page.waitForTimeout(DELAY * 2.5);
      expect(await names()).toEqual(['b', 'c', 'a']);
      await expect(nameHeader()).not.toHaveAttribute('aria-sort', /.+/);
      // The descending sort, already replaced when its turn came, was never read
      expect(await reads() - before).toBe(2);
   });

   test(`${tab} tab: a single click sorts once in ascending order`, async () => {
      await open();
      const before = await reads();
      await clickHeader(1);
      await expect.poll(names).toEqual(['a', 'b', 'c']);
      await page.waitForTimeout(DELAY * 1.5);
      expect(await reads() - before).toBe(1);
   });
}

// The headers of the same table twice were told apart by their name: the arrow was on both, or on the wrong one
test('query tab: columns with the same name are sorted one at a time', async () => {
   await openQuery('SELECT a.id, b.id, b.name FROM numbers a JOIN numbers b ON b.id = a.id ORDER BY a.id LIMIT 3');
   const headers = page.locator('.workspace-query-results .th[role="columnheader"] >> visible=true').filter({ has: page.locator('.table-column-name') });
   const sorts = () => headers.evaluateAll(cells => cells.map(cell => cell.getAttribute('aria-sort')));
   const titles = await headers.locator('.table-column-name').allInnerTexts();
   const click = async (index: number) => {
      await headers.nth(index).locator('.table-column-name').click();
      await page.waitForTimeout(DELAY * 1.5);
   };

   await click(1);
   expect(await sorts()).toEqual([null, 'ascending', null]);
   await click(1);
   expect(await sorts()).toEqual([null, 'descending', null]);
   expect(await names()).toEqual(['a', 'c', 'b']);
   await click(0);
   expect(await sorts()).toEqual(['ascending', null, null]);
   expect(await names()).toEqual(['b', 'c', 'a']);
   expect(await headers.locator('.table-column-name').allInnerTexts()).toEqual(titles);
});
