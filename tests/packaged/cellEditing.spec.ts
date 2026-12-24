/**
 * The text of a cell and its highlight must not move when a double click opens its editor, in the data grid and in the
 * table structure. It compares the pixels of the text before and after: boxes with the same size and position can
 * still draw it on another line, and what breaks it is rarely in the rules of the editor (fonts, themes, other cells
 * of the row...). At every text size and at the common display scales, because each one rounds differently.
 *
 *   npm run compile && npm run test:cell-editing    # on dist/, without packaging the app
 */
import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CDPSession, ElectronApplication, Locator, Page } from 'playwright';

import { closeModals, connectFromUi, invoke, launchPackaged, withStores } from '../helpers/electronApp';

const UID = 'CELLEDITING';
const TEXT_SIZES = ['xsmall', 'small', 'medium', 'large', 'xlarge', 'xxlarge'];
const DISPLAY_SCALES = [1, 1.25, 1.5];

let tmpDir: string;
let app: ElectronApplication;
let page: Page;
let cdp: CDPSession;

test.beforeAll(async () => {
   tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-cells-'));
   ({ app, page } = await launchPackaged(path.join(tmpDir, 'profile')));
   await closeModals(page);

   const databasePath = path.join(tmpDir, 'cells.db');
   fs.writeFileSync(databasePath, '');
   await withStores(page, (stores, { uid, databasePath }) => {
      stores.get('connections').addConnection({
         uid, name: 'Cells', client: 'sqlite', databasePath, host: '', port: null, user: '', password: '', ask: false, readonly: false, singleConnectionMode: false, ssl: false, untrustedConnection: false, ssh: false
      });
   }, { uid: UID, databasePath });
   await connectFromUi(page, UID);

   // What the other cells of the row hold matters: in a table row they share the baseline. An empty text has none of its
   // own (its bottom edge is used), and glyphs missing in the interface font come from others, with another ascent
   const seed = await invoke(page, 'raw-query', {
      uid: UID,
      schema: 'main',
      query: `CREATE TABLE "cells" ("id" INTEGER PRIMARY KEY, "name" VARCHAR(50), "day" DATE, "moment" DATETIME, "flag" BOOLEAN, "other" VARCHAR(50));
         INSERT INTO "cells" VALUES (1, 'Hxgp', '2026-01-02', '2026-01-02 10:11:12', 'true', 'plain'),
            (2, 'Hxgp', '2026-01-02', '2026-01-02 10:11:12', 'true', '日本語 한국어 ไทย 🙂 عربي'),
            (3, 'Hxgp', '2026-01-02', '2026-01-02 10:11:12', 'true', '');`
   });
   expect(seed.status, JSON.stringify(seed.response)).toBe('success');

   cdp = await page.context().newCDPSession(page);
});

test.afterAll(async () => {
   await app?.close();
   if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** Amount of text on each row of pixels of the cell */
async function textProfile (cell: Locator): Promise<number[]> {
   const box = await cell.boundingBox();
   // Only the first characters: the number inputs have their spin buttons after them
   const clip = { x: box.x + 1, y: box.y, width: Math.min(box.width - 3, 22), height: box.height - 2, scale: 1 };
   const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', clip });
   return page.evaluate(async data => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      return Array.from({ length: image.height }, (_, y) => {
         let sum = 0;
         for (let x = 0; x < image.width; x++) sum += pixels[(y * image.width + x) * 4 + 1];
         return sum;
      });
   }, data);
}

/** Pixels the text moved by (negative: up), as the offset where the two profiles match best */
function movedBy (before: number[], after: number[]): number {
   const difference = (offset: number) => before.reduce((sum, value, y) => sum + Math.abs(value - (after[y + offset] ?? 0)), 0);
   return [0, -1, 1, -2, 2, -3, 3, -4, 4].reduce((best, offset) => difference(offset) < difference(best) ? offset : best);
}

/** Double clicks the cells at every text size and display scale, and returns the ones whose text moves. Not the ones edited with
 * a select: it opens as an empty search field */
async function findMovingCells (rows: number[], columns: Record<string, number>): Promise<string[]> {
   const moving: string[] = [];
   // Paint only, no layout: text and background of the same colors in the cell and in its editor
   const style = await page.addStyleTag({
      content: `.tbody .td, .tbody .td * { color: #fff !important; box-shadow: none !important; caret-color: transparent !important; transition: none !important; }
         .tbody .td { background: #000 !important; }
         .tbody .td * { background: transparent !important; }
         .tbody .td *::selection { color: #fff !important; background: #000 !important; }`
   });
   for (const scale of DISPLAY_SCALES) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 800, deviceScaleFactor: scale, mobile: false });
      for (const size of TEXT_SIZES) {
         await withStores(page, (stores, size) => stores.get('settings').changeUiFontSize(size), size);
         await page.waitForTimeout(150);
         for (const row of rows) {
            for (const [name, index] of Object.entries(columns)) {
               const cell = page.locator('.workspace-query-results .tbody .tr >> visible=true').nth(row).locator('.td:visible').nth(index);
               const before = await textProfile(cell);
               expect(Math.max(...before), `text of the cell "${name}"`).toBeGreaterThan(0);
               await cell.locator('.cell-content').dblclick({ position: { x: 5, y: 8 } });
               await expect(cell.locator('.editable-field')).toBeVisible();
               const pixels = movedBy(before, await textProfile(cell));
               if (pixels) moving.push(`${name}, row ${row + 1}, text ${size}, scale ${scale}: ${pixels}px`);
               await page.keyboard.press('Escape');
               await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
               await expect(cell.locator('.editable-field')).toHaveCount(0);
            }
         }
      }
   }
   await style.evaluate(element => (element as HTMLElement).remove());
   return moving;
}

async function openTab (type: string) {
   await withStores(page, (stores, { uid, type }) => {
      stores.get('workspaces').newTab({ uid, schema: 'main', elementName: 'cells', elementType: 'table', type });
   }, { uid: UID, type });
   await page.locator('.workspace-query-results .tbody .cell-content >> visible=true').first().waitFor();
}

test('text of the data grid cells stays still when edited', async () => {
   test.setTimeout(180000);
   await openTab('data');
   expect(await findMovingCells([0, 1, 2], { name: 1, day: 2, moment: 3 })).toEqual([]);
});

test('text of the table structure cells stays still when edited', async () => {
   test.setTimeout(180000);
   await openTab('table-props');
   expect(await findMovingCells([1], { name: 2, length: 4 })).toEqual([]);
});

/** Double clicks a cell at every text size, and returns the cases where its highlight isn't the one of the selected cell */
async function findChangingHighlights (column: number): Promise<string[]> {
   const changing: string[] = [];
   // Only the highlight is left, with the colors of the theme
   const style = await page.addStyleTag({
      content: `.tbody .td, .tbody .td * { color: transparent !important; caret-color: transparent !important; transition: none !important; }
         .tbody .td *::selection { background: transparent !important; }`
   });
   await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 800, deviceScaleFactor: 1, mobile: false });
   for (const gridBorder of ['2px', '0.05rem']) { // the default and the one of GitHub Dark: the cells are taller than their text
      await page.evaluate(width => document.querySelector<HTMLElement>('#wrapper').style.setProperty('--grid-border-width', width), gridBorder);
      for (const size of TEXT_SIZES) {
         await withStores(page, (stores, size) => stores.get('settings').changeUiFontSize(size), size);
         await page.waitForTimeout(150);
         const cell = page.locator('.workspace-query-results .tbody .tr >> visible=true').nth(1).locator('.td:visible').nth(column);
         const shot = async () => {
            await page.mouse.move(0, 0);
            const box = await cell.boundingBox();
            return (await cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } })).data;
         };
         const plain = await shot();
         await cell.click({ position: { x: 5, y: 8 } });
         const selected = await shot();
         expect(selected, 'the selected cell is highlighted').not.toBe(plain);
         await cell.locator('.cell-content').dblclick({ position: { x: 5, y: 8 } });
         await expect(cell.locator('.editable-field')).toBeVisible();
         if (await shot() !== selected) changing.push(`grid border ${gridBorder}, text ${size}`);
         await page.keyboard.press('Escape');
         await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
         await expect(cell.locator('.editable-field')).toHaveCount(0);
         // Another row, so that the cell isn't selected anymore
         await page.locator('.workspace-query-results .tbody .tr >> visible=true').nth(0).locator('.td:visible').nth(column).click();
      }
   }
   await style.evaluate(element => (element as HTMLElement).remove());
   return changing;
}

test('highlight of the data grid cells stays the same when edited', async () => {
   test.setTimeout(120000);
   await openTab('data');
   expect(await findChangingHighlights(1)).toEqual([]);
});

test('highlight of the table structure cells stays the same when edited', async () => {
   test.setTimeout(120000);
   await openTab('table-props');
   expect(await findChangingHighlights(2)).toEqual([]);
});
