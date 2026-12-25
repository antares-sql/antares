import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { createExportTask, createImportTask } from '../../../src/main/workers/transferTask';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-transfer-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const fakeHost = () => ({ send: vi.fn(), logError: vi.fn(), onClosed: vi.fn() });

describe('cancelling a transfer while its driver is loading', () => {
   it('export: ends as cancelled, no file written', async () => {
      const host = fakeHost();
      const task = createExportTask(host);
      const outputFile = path.join(dir, 'dump.sql');
      const init = task({
         type: 'init',
         client: { name: 'sqlite', config: { databasePath: path.join(dir, 'a.db'), readonly: false } },
         tables: [],
         options: { schema: 'main', outputFile, includes: {} }
      });
      await task({ type: 'cancel' });
      await init;

      expect(host.send.mock.calls).toEqual([[{ type: 'cancel', payload: undefined }]]);
      expect(host.logError).not.toHaveBeenCalled();
      expect(fs.existsSync(outputFile)).toBe(false);
   });

   it('import: ends as cancelled, nothing run', async () => {
      const host = fakeHost();
      const task = createImportTask(host);
      const databasePath = path.join(dir, 'b.db');
      const init = task({
         type: 'init',
         dbConfig: { databasePath, readonly: false } as never,
         options: { uid: 'c1', type: 'sqlite', schema: 'main', file: path.join(dir, 'missing.sql') }
      });
      await task({ type: 'cancel' });
      await init;

      expect(host.send.mock.calls).toEqual([[{ type: 'cancel', payload: undefined }]]);
      expect(fs.existsSync(databasePath)).toBe(false);
   });
});
