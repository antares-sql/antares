import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

const RENDERER = path.resolve(__dirname, '../../../src/renderer');

/**
 * Main can release the remote objects of a page that is still alive (a late `render-view-deleted` of the page
 * before a reload has the same process id): a kept one then fails at every call, until the next reload
 */
describe('objects of @electron/remote', () => {
   it('are asked for at each use, never kept', () => {
      const kept = fs.readdirSync(RENDERER, { recursive: true, encoding: 'utf8' })
         .filter(file => /\.(vue|ts)$/.test(file))
         .flatMap(file => fs.readFileSync(path.join(RENDERER, file), 'utf8').split(/\r?\n/)
            .filter(line => /=\s*(\w+\()?getCurrent(Window|WebContents)\(\)\)?;?\s*$/.test(line))
            .map(line => `${path.basename(file)}: ${line.trim()}`));

      expect(kept).toEqual([]);
   });
});
