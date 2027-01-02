/**
 * External tables of Firebird: their rows are in a file of the server, that only grows. Written again by a dump or a copy
 * they would be twice in that file, for every database that uses it. The server of the tests doesn't open any file.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { previewFile } from '../../src/main/libs/dataCopy/prepareDataCopy';
import { getEngine } from '../helpers/loadedEngines';
import { copy } from './helpers/copy';
import { getTestEngines } from './helpers/engines';
import { differences } from './helpers/migrate';
import { openPlace, Place } from './helpers/places';

const FILE = '/tmp/it\'s here.dat';
const SETUP = [
   'CREATE TABLE PLAIN (ID INTEGER)',
   'INSERT INTO PLAIN VALUES (1)',
   `CREATE TABLE "outside" EXTERNAL FILE '${FILE.replaceAll('\'', '\'\'')}' (ID INTEGER NOT NULL, NAME CHAR(10) DEFAULT 'x', CONSTRAINT POSITIVE CHECK (ID > 0))`,
   'COMMENT ON TABLE "outside" IS \'of another program\'',
   'CREATE TRIGGER TR FOR "outside" BEFORE INSERT AS BEGIN NEW.ID = 5; END',
   'CREATE VIEW V AS SELECT ID FROM "outside"'
];

for (const engine of getTestEngines().filter(({ name }) => name === 'firebird')) {
   describe.sequential('firebird external tables', () => {
      let source: Place;
      let target: Place;
      const warning = { code: 'externalRows', table: 'outside', file: FILE };
      const files = async ({ client, schema }: Place) => {
         const [{ tables }] = await client.getStructure(new Set([schema]));
         return Object.fromEntries(tables.map(({ name, externalFile }: { name: string; externalFile?: string }) => [name, externalFile]));
      };

      beforeAll(async () => {
         source = await openPlace(engine, 'it_ext_src');
         target = await openPlace(engine, 'it_ext_dst');
         await source.reset();
         for (const sql of SETUP) await source.client.raw(sql, { split: false });
      });
      beforeEach(() => target.reset());
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('are listed with their file', async () => {
         expect(await files(source)).toEqual({ PLAIN: undefined, outside: FILE, V: undefined });
      });

      it('are copied without their rows, and the copy tells it', async () => {
         expect(await copy(source, target)).toEqual({ type: 'end', error: undefined, warnings: [warning] });
         expect(await files(target)).toEqual(await files(source));
         expect(await differences(source, target, { comments: true })).toEqual([]);
         expect((await target.client.raw('SELECT ID FROM PLAIN')).rows).toEqual([{ ID: 1 }]);
      });

      it('are in a dump without their rows, and a comment tells it', async () => {
         const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-external-'));
         try {
            const outputFile = path.join(dir, 'dump.sql');
            const tables = [{ table: 'outside', includeStructure: true, includeContent: true, includeDropStatement: false }];
            const exporter = await getEngine(engine.name).createExporter(source.client, tables, { schema: source.schema, outputFile, outputFormat: 'sql', includes: {}, sqlInsertAfter: 250, sqlInsertDivider: 'bytes' } as never);
            await exporter.run();
            const dump = fs.readFileSync(outputFile, 'utf8');
            expect(dump).toContain('CREATE TABLE "outside" EXTERNAL FILE \'/tmp/it\'\'s here.dat\' (');
            expect(dump).toMatch(/-- .*rows of outside are not in this dump.*\/tmp\/it's here\.dat/);
            expect(dump).not.toContain('INSERT INTO');
         }
         finally {
            await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 });
         }
      });

      it('become ordinary ones in another engine, and the preview tells it', async () => {
         const tables = ['PLAIN', 'outside'].map(table => ({ table, includeStructure: true, includeContent: table === 'PLAIN', includeDropStatement: false }));
         const { differences: found } = await previewFile(source.client, 'sqlite', { schema: source.schema, tables } as never);
         expect(found.filter(({ code }) => code === 'externalTable')).toEqual([{ code: 'externalTable', level: 'adapted', table: 'outside' }]);
      });
   });
}
