/**
 * The main process answers only to the page of the app, recognized by its path: the app must work in any folder.
 * Only on Windows, where a junction puts the packaged app in another folder without copying it (elsewhere the path of
 * a link is resolved): the other systems have the unit tests of `validateSender`.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { findPackagedApp, invoke, launchPackaged } from '../helpers/electronApp';

test.skip(process.platform !== 'win32' || !!process.env.ANTARES_TEST_COMPILED, 'Needs the packaged app on Windows');

let tmpDir: string;
const previousApp = process.env.ANTARES_PACKAGED_APP;

test.beforeAll(() => {
   tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-folder-'));
});

test.afterEach(() => {
   if (previousApp === undefined) delete process.env.ANTARES_PACKAGED_APP;
   else process.env.ANTARES_PACKAGED_APP = previousApp;
});

test.afterAll(() => {
   if (!tmpDir) return;
   // The links first: only them, never what they point to
   for (const entry of fs.readdirSync(tmpDir, { withFileTypes: true }))
      if (entry.isSymbolicLink()) fs.unlinkSync(path.join(tmpDir, entry.name));
   fs.rmSync(tmpDir, { recursive: true, force: true });
});

for (const [index, folder] of ['Program Files', 'Anna Müller 日本', '100% a#b'].entries()) {
   test(`the app answers to its window in the folder "${folder}"`, async () => {
      const executable = findPackagedApp();
      const link = path.join(tmpDir, folder);
      fs.symlinkSync(path.dirname(executable), link, 'junction');
      process.env.ANTARES_PACKAGED_APP = path.join(link, path.basename(executable));

      const { app, page } = await launchPackaged(path.join(tmpDir, `profile${index}`));
      try {
         expect(await app.evaluate(({ app }) => app.getAppPath())).toContain(folder);
         const databasePath = path.join(tmpDir, `test${index}.db`);
         fs.writeFileSync(databasePath, '');
         const result = await invoke(page, 'test-connection', { uid: 'FOLDER', client: 'sqlite', databasePath, readonly: false });
         expect(result.status, JSON.stringify(result.response)).toBe('success');
      }
      finally {
         await app.close();
      }
   });
}
