import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeRowsFile } from '../../../src/main/libs/dataExport/rowsWriter';
import { RowsBatch } from '../../../src/main/libs/db/core/contracts';

let dir: string;
beforeEach(() => {
   dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-rows-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Blocks bigger than the buffer of the file, that come after it was opened */
async function * batches (): AsyncGenerator<RowsBatch> {
   for (let i = 0; i < 3; i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
      yield { fields: [{ name: 'a', type: 'VARCHAR' }], rows: [['x'.repeat(100000)]] } as RowsBatch;
   }
}
const format = { type: 'csv' as const, table: 't', client: 'mysql' as const };

describe('writeRowsFile', () => {
   it('writes the rows, and leaves no temporary file', async () => {
      const file = path.join(dir, 'rows.csv');
      expect(await writeRowsFile(batches(), file, format)).toBe(3);
      expect(fs.readdirSync(dir)).toEqual(['rows.csv']);
   });

   it('fails when the file can\'t be written, instead of waiting forever', async () => {
      await expect(writeRowsFile(batches(), path.join(dir, 'missing', 'rows.csv'), format)).rejects.toThrow('ENOENT');
   });
});
