/**
 * The data grid renders only the rows around the visible ones: what the user does with a row must work also when the
 * row is scrolled out of them.
 *
 *   npm run compile && npm run test:grid-scrolling    # on dist/, without packaging the app
 */
import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ElectronApplication, Page } from 'playwright';

import { closeModals, connectFromUi, invoke, launchPackaged, withStores } from '../helpers/electronApp';

const UID = 'GRIDSCROLL';
const GRID = '.workspace-query-results >> visible=true';

let tmpDir: string;
let app: ElectronApplication;
let page: Page;
let clipboard: string;

test.beforeAll(async () => {
   tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-grid-'));
   ({ app, page } = await launchPackaged(path.join(tmpDir, 'profile')));
   await closeModals(page);
   clipboard = await app.evaluate(({ clipboard }) => clipboard.readText());

   const databasePath = path.join(tmpDir, 'grid.db');
   fs.writeFileSync(databasePath, '');
   await withStores(page, (stores, { uid, databasePath }) => {
      stores.get('connections').addConnection({
         uid, name: 'Grid', client: 'sqlite', databasePath, host: '', port: null, user: '', password: '', ask: false, readonly: false, singleConnectionMode: false, ssl: false, untrustedConnection: false, ssh: false
      });
   }, { uid: UID, databasePath });
   await connectFromUi(page, UID);

   for (const table of ['numbers', 'others']) {
      const seed = await invoke(page, 'raw-query', {
         uid: UID,
         schema: 'main',
         query: `CREATE TABLE "${table}" ("id" INTEGER PRIMARY KEY, "name" VARCHAR(50));
            WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000) INSERT INTO "${table}" SELECT i, 'name ' || i FROM n;`
      });
      expect(seed.status, JSON.stringify(seed.response)).toBe('success');
   }
});

test.afterAll(async () => {
   // The clipboard is the one of the system
   await app?.evaluate((electron, text) => electron.clipboard.writeText(text), clipboard ?? '').catch((): null => null);
   await app?.close();
   if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

const openTable = async (elementName: string) => {
   await withStores(page, (stores, { uid, elementName }) => {
      stores.get('workspaces').newTab({ uid, schema: 'main', elementName, elementType: 'table', type: 'data' });
   }, { uid: UID, elementName });
   await page.locator('.workspace-query-results .tbody .cell-content >> visible=true').first().waitFor();
};

const cell = (id: number) => page.locator('.workspace-query-results .tbody .cell-content >> visible=true').getByText(`name ${id}`, { exact: true });

/** Scrolls the grid and waits for longer than any delay before the rows are rendered */
const scrollToRow = async (row: number) => {
   await page.locator('.workspace-query-results .vscroll >> visible=true').evaluate((el, row) => {
      el.scrollTop = row * 23;
   }, row);
   await page.waitForTimeout(400);
};

/** Reads the clipboard once the copy is done */
const copied = async () => {
   await app.evaluate(({ clipboard }) => clipboard.writeText('-'));
   await page.keyboard.press('Control+c');
   await page.waitForTimeout(200);
   return app.evaluate(({ clipboard }) => clipboard.readText());
};

test.beforeEach(async () => {
   await withStores(page, (stores, uid) => {
      const workspaces = stores.get('workspaces');
      for (const tab of [...workspaces.getWorkspace(uid).tabs]) workspaces.closeTab({ uid, tab: tab.uid });
   }, UID);
   await openTable('numbers');
   await page.locator(GRID).first().waitFor();
});

test('rows are there while the grid scrolls, not only when it stops', async () => {
   const empty = await page.locator('.workspace-query-results .vscroll >> visible=true').evaluate(async el => {
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      let empty = 0;
      for (let i = 0; i < 60; i++) {
         el.scrollTop += 200;
         await frame(); // Scroll event and rendering of this frame
         await frame();
         const box = el.getBoundingClientRect();
         if (!document.elementFromPoint(box.left + 20, box.top + box.height / 2)?.closest('.tr')) empty++;
      }
      return empty;
   });
   expect(empty).toBe(0);
});

test('the selected cell is copied when its row is scrolled away', async () => {
   await withStores(page, stores => stores.get('settings').changeDefaultCopyType('cell'));
   await cell(5).click();
   expect(await copied()).toBe('name 5');
   await scrollToRow(200);
   expect(await copied()).toBe('name 5');
});

test('Enter edits the selected cell after its row was scrolled away and back', async () => {
   await cell(5).click();
   await scrollToRow(200);
   await scrollToRow(0);
   await page.keyboard.press('Enter');
   await expect(page.locator('.editable-field')).toBeVisible();
   await page.keyboard.press('Escape');
});

test('the values of a column are copied, of the rows scrolled away too', async () => {
   const read = async () => {
      await page.waitForTimeout(300);
      // Windows gives back its own line ends
      return (await app.evaluate(({ clipboard }) => clipboard.readText())).replaceAll('\r\n', '\n');
   };
   const menu = async (submenu: string, entry: string) => {
      await page.locator('.context-element >> visible=true').filter({ hasText: submenu }).first().hover();
      await page.locator('.context-submenu .context-element >> visible=true').filter({ hasText: entry }).click();
   };

   const header = page.locator('.workspace-query-results .th .table-column-name >> visible=true').getByText('id', { exact: true });
   await header.click({ button: 'right' });
   await menu('Copy column', 'SQL list');
   expect(await read()).toBe(Array.from({ length: 1000 }, (_, i) => i + 1).join(', '));

   await cell(2).click({ button: 'right' });
   await page.locator('.context-element >> visible=true').filter({ hasText: 'Copy' }).first().hover();
   await expect(page.locator('.context-submenu .context-element').filter({ hasText: 'Column (' })).toHaveCount(0);
   await page.keyboard.press('Escape');

   await cell(2).click();
   await cell(4).click({ modifiers: ['Shift'] });
   await cell(3).click({ button: 'right' });
   await menu('Copy', 'SQL list');
   expect(await read()).toBe('\'name 2\', \'name 3\', \'name 4\'');

   await cell(3).click({ button: 'right' });
   await menu('Copy', 'one per line');
   expect(await read()).toBe('name 2\nname 3\nname 4');
});

test('the notification of a copy tells how many rows were copied', async () => {
   const copyJson = async (id: number) => {
      await cell(id).click({ button: 'right' });
      await page.locator('.context-element >> visible=true').filter({ hasText: 'Copy' }).first().hover();
      await page.locator('.context-submenu .context-element >> visible=true').filter({ hasText: '(JSON)' }).click();
   };

   await cell(2).click();
   await copyJson(2);
   await expect(page.locator('#notifications-board .toast').filter({ hasText: '1 row copied' })).toBeVisible();

   await cell(4).click({ modifiers: ['Shift'] });
   await copyJson(3);
   await expect(page.locator('#notifications-board .toast').filter({ hasText: '3 rows copied' })).toBeVisible();
});

test('rows with computed columns are copied as SQL INSERT', async () => {
   const copyInsert = async (content: string) => {
      await withStores(page, (stores, { uid, content }) => {
         stores.get('workspaces').newTab({ uid, type: 'query', content, schema: 'main', autorun: true });
      }, { uid: UID, content });
      await page.locator('.workspace-query-results .tbody .cell-content >> visible=true').getByText('computed', { exact: true }).click({ button: 'right' });
      await page.locator('.context-element >> visible=true').filter({ hasText: 'Copy' }).first().hover();
      await page.locator('.context-submenu .context-element >> visible=true').filter({ hasText: '(SQL INSERT)' }).click();
      await expect(page.locator('.context-overlay')).toHaveCount(0);
      await page.waitForTimeout(300);
      return app.evaluate(({ clipboard }) => clipboard.readText());
   };

   // The table of the first column that has one
   expect(await copyInsert('SELECT \'computed\' AS label, name FROM numbers WHERE id = 7')).toBe('INSERT INTO "numbers" ("label", "name") VALUES (\'computed\',\'name 7\');');
   // No table at all: named as the tab, like the Copy menu of the results
   expect(await copyInsert('SELECT \'computed\' AS label')).toMatch(/^INSERT INTO "query-\d+" \("label"\) VALUES \('computed'\);$/);
});

test('the context menu edits the cell it was opened on, after scrolling', async () => {
   await scrollToRow(200);
   for (const withKeyboard of [false, true]) {
      await cell(205).click({ button: 'right' });
      const item = page.locator('.context-element', { hasText: 'Edit cell' });
      if (withKeyboard) await item.press('Enter');
      else await item.click();
      await expect(page.locator('.editable-field')).toBeFocused();
      await expect(page.locator('.editable-field')).toHaveValue('name 205');
      await page.keyboard.press('Escape');
      await expect(page.locator('.editable-field')).toHaveCount(0);
   }
});

test('the arrows go back to the selection scrolled away', async () => {
   await cell(5).click();
   await scrollToRow(200);
   await page.keyboard.press('ArrowDown');
   await expect(cell(6)).toBeInViewport();
   await expect(page.locator('.workspace-query-results .td.selected >> visible=true')).toHaveText('name 6');
});

test('the arrows never leave the selected cell under the header or the row numbers', async () => {
   const seed = await invoke(page, 'raw-query', {
      uid: UID,
      schema: 'main',
      query: `CREATE TABLE "wide" AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200)
         SELECT ${Array.from({ length: 15 }, (_, c) => `'cell ' || i || ' ${c}' AS "a_long_column_${c}"`).join(', ')} FROM n`
   });
   expect(seed.status, JSON.stringify(seed.response)).toBe('success');
   await openTable('wide');

   /** Pixels of the selected cell out of sight on each side: covered, or out of the grid */
   const hidden = () => page.locator('.workspace-query-results .vscroll >> visible=true').evaluate(grid => {
      const cell = grid.querySelector('.td.selected').getBoundingClientRect();
      const area = grid.getBoundingClientRect();
      const top = grid.querySelector('.th:not(.row-number)').getBoundingClientRect().bottom;
      const left = grid.querySelector('.th.row-number')?.getBoundingClientRect().right ?? area.left;
      return [top - cell.top, cell.bottom - area.top - grid.clientHeight, left - cell.left, cell.right - area.left - grid.clientWidth]
         .map(pixels => Math.max(0, Math.round(pixels)));
   });

   try {
      for (const isOn of [false, true]) {
         await withStores(page, (stores, isOn) => {
            stores.get('settings').changeShowColumnTypes(isOn);
            stores.get('settings').changeShowRowNumbers(isOn);
         }, isOn);
         await scrollToRow(0);
         await page.locator('.workspace-query-results .tbody .cell-content >> visible=true').getByText('cell 3 0', { exact: true }).click();

         for (const [key, times] of [['ArrowDown', 40], ['ArrowUp', 35], ['ArrowRight', 14], ['ArrowLeft', 14]] as const) {
            for (let i = 0; i < times; i++) {
               await page.keyboard.press(key);
               await page.waitForTimeout(20);
               expect(await hidden(), `${key} ${i + 1}, types and row numbers ${isOn}`).toEqual([0, 0, 0, 0]);
            }
         }
         await expect(page.locator('.workspace-query-results .td.selected >> visible=true')).toHaveText('cell 8 0');
      }
   }
   finally {
      await withStores(page, stores => {
         stores.get('settings').changeShowColumnTypes(false);
         stores.get('settings').changeShowRowNumbers(false);
      });
   }
});

test('a cell being edited keeps its text when scrolled out of sight', async () => {
   await cell(5).dblclick();
   await page.locator('.editable-field').fill('changed');
   await scrollToRow(35);
   await scrollToRow(0);
   await expect(page.locator('.editable-field')).toHaveValue('changed');
   await page.keyboard.press('Escape');
});

test('the keyboard works after a row being edited is gone', async () => {
   await cell(5).dblclick();
   await scrollToRow(300);
   await cell(305).click();
   await page.keyboard.press('ArrowDown');
   await expect(page.locator('.workspace-query-results .td.selected >> visible=true')).toHaveText('name 306');
});

const changeCell = async () => {
   await scrollToRow(0);
   await cell(5).dblclick();
   await page.locator('.editable-field').fill('changed');
   await page.keyboard.press('Enter');
   await page.locator('.row-changes-bar').waitFor();
};

test('a text copied from the preview of the changes is not replaced by the cell', async () => {
   await changeCell();
   await page.locator('.row-changes-bar button').first().click();
   await page.locator('.row-changes-preview .code-preview-code').first().waitFor();
   await page.locator('.row-changes-preview').evaluate(element => window.getSelection().selectAllChildren(element));
   const text = await copied();
   await page.keyboard.press('Escape');
   await page.locator('.row-changes-bar button').nth(1).click();
   expect(text).toContain('UPDATE');
});

test('a text copied from a field is not replaced by the cell changed before', async () => {
   await changeCell();
   const field = page.getByPlaceholder('Search schemas and elements').locator('visible=true').first();
   await field.fill('searched');
   await field.selectText();
   const text = await copied();
   await page.keyboard.press('Enter');
   const isEditing = await page.locator('.editable-field').count();
   await field.fill('');
   await page.keyboard.press('Escape');
   await page.locator('.row-changes-bar button').nth(1).click();
   expect(text).toBe('searched');
   expect(isEditing).toBe(0);
});

test('a tab shown again keeps its scroll and its rows', async () => {
   await scrollToRow(500);
   await openTable('others');
   await expect(cell(1)).toBeInViewport();
   await withStores(page, (stores, uid) => {
      const workspaces = stores.get('workspaces');
      workspaces.selectTab({ uid, tab: workspaces.getWorkspace(uid).tabs[0].uid });
   }, UID);
   await expect(cell(505)).toBeInViewport();
});
