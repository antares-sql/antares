/**
 * Guard of the upgrade harness: every previous release starts on a temp profile, reports its version and quits
 * cleanly, so that the next app can open the same profile.
 */
import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { killOldApps, launchOld, previousVersions } from './helpers/oldApp';

const versions = previousVersions();

test.describe.configure({ timeout: 180000 });

if (!versions.length) test.skip(true, 'No previous portable builds: run node scripts/releaseCheck/previousVersions.js (Windows only)');

for (const previous of versions) {
   test.describe(`${previous.label} ${previous.version}`, () => {
      let profileDir: string;

      test.beforeAll(() => {
         profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `antares-old-${previous.label}-`));
      });

      test.afterAll(() => {
         killOldApps();
         fs.rmSync(profileDir, { recursive: true, force: true });
      });

      test('reports its own version', async () => {
         const old = await launchOld(previous, profileDir);
         try {
            const version = await old.page.evaluate(() => require('@electron/remote').app.getVersion());
            expect(version).toBe(previous.version);
         }
         finally {
            await old.quit();
         }
      });

      test('quits cleanly and frees the profile', async () => {
         const old = await launchOld(previous, profileDir);
         await old.quit();
         const again = await launchOld(previous, profileDir);
         await again.quit();
      });
   });
}
