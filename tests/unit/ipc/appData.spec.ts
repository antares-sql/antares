import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';

import { APP_DATA_FILES, deleteAppDataFiles } from '../../../src/main/libs/misc/appData';

describe('deleteAppDataFiles', () => {
   let dir: string;

   afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

   it('deletes the data files of Antares and keeps everything else', () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-data-'));
      for (const file of ['connections.json', 'notes.json', 'session', 'other.json']) fs.writeFileSync(path.join(dir, file), '{}');
      fs.mkdirSync(path.join(dir, 'logs'));

      expect(deleteAppDataFiles(dir)).toEqual(['connections.json', 'notes.json', 'session']);
      expect(fs.readdirSync(dir).sort()).toEqual(['logs', 'other.json']);
   });

   it('covers every electron-store file of the app', () => {
      for (const name of ['connections', 'notes', 'tabs', 'history', 'settings', 'shortcuts', 'themes', 'ai-chats', 'command-palette', 'known_hosts'])
         expect(APP_DATA_FILES).toContain(`${name}.json`);
   });
});
