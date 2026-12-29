/**
 * An export that stops can't leave a dump that looks whole, nor lose the one that was there: errors, lost connections,
 * tables that don't exist anymore.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BaseExporter } from '../../src/main/libs/exporters/BaseExporter';
import { getEngine } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-export-safety-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Error of the export, undefined if it completed */
const run = async (exporter: Pick<BaseExporter, 'on' | 'run'>) => {
   let error: unknown;
   exporter.on('error', err => {
      error ??= err;
   });
   await exporter.run().catch((): null => null);
   return error === undefined ? undefined : String(error);
};

describe.each(['sql', 'sql.gz', 'sql.zip'])('output file (%s)', outputFormat => {
   const options = (outputFile: string) => ({ outputFile, outputFormat }) as never;
   const at = (name: string) => path.join(dir, `${outputFormat}-${name}`);
   const left = (file: string) => fs.readdirSync(dir).filter(name => name.startsWith(path.basename(file)) && name !== path.basename(file));

   class Failing extends BaseExporter {
      async dump () {
         await this.writeString('x'.repeat(200000));
         throw new Error('lost');
      }
   }
   class Whole extends BaseExporter {
      async dump () {
         await this.writeString('SELECT 1;');
      }
   }

   it('a failed export keeps the old file, and leaves nothing of the new one', async () => {
      const [old, missing] = [at('old'), at('missing')];
      fs.writeFileSync(old, 'the last good dump');
      for (const file of [old, missing]) {
         expect(await run(new Failing([], options(file)))).toContain('lost');
         expect(left(file)).toEqual([]);
      }
      expect(fs.readFileSync(old, 'utf8')).toBe('the last good dump');
      expect(fs.existsSync(missing)).toBe(false);
   });

   it('a cancelled export keeps the old file', async () => {
      const file = at('cancelled');
      fs.writeFileSync(file, 'the last good dump');
      const exporter = new Whole([], options(file));
      exporter.on('start', () => exporter.cancel());
      expect(await run(exporter)).toBeUndefined();
      expect(fs.readFileSync(file, 'utf8')).toBe('the last good dump');
      expect(left(file)).toEqual([]);
   });

   it('a complete export takes its place', async () => {
      const file = at('whole');
      fs.writeFileSync(file, 'old');
      expect(await run(new Whole([], options(file)))).toBeUndefined();
      expect(fs.readFileSync(file, 'latin1')).not.toBe('old');
      expect(left(file)).toEqual([]);
   });

   it('never takes the place of a file created in the meantime', async () => {
      const file = at('meantime');
      const exporter = new Whole([], options(file));
      exporter.on('start', () => fs.writeFileSync(file, 'of another program'));
      expect(await run(exporter)).toContain('created by something else');
      expect(fs.readFileSync(file, 'utf8')).toBe('of another program');
      expect(left(file)).toEqual([]);
   });
});

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} export that can't be completed`, () => {
      let place: Place;
      const file = path.join(dir, `${engine.name}.sql`);
      const q = (name: string) => place.client.dialect.quoteIdentifier(name);
      const ref = (table: string) => ['sqlite', 'firebird'].includes(engine.name) ? q(table) : `${q(place.schema)}.${q(table)}`;

      beforeAll(async () => {
         place = await openPlace(engine, `it_export_${engine.name}`);
         await place.reset();
      });
      afterAll(async () => await place?.close());

      const createExporter = (table: string) => {
         const tables = [{ table, includeStructure: true, includeContent: true, includeDropStatement: true }];
         return getEngine(engine.name).createExporter(place.client, tables, {
            schema: place.schema, tables, includes: {}, outputFormat: 'sql', outputFile: file, sqlInsertAfter: 250, sqlInsertDivider: 'bytes'
         });
      };

      it('refuses a table that is not there anymore: the dump would only drop it', async () => {
         expect(await run(createExporter('gone') as never)).toBeTruthy();
         expect(fs.existsSync(file)).toBe(false);
      });

      // The others read from a file, or can't be disconnected here
      it.runIf(['mysql', 'maria', 'pg', 'mssql', 'firebird'].includes(engine.name))('fails when the connection is lost', async () => {
         await place.client.raw(`CREATE TABLE ${ref('big')} (${q('id')} INTEGER, ${q('s')} VARCHAR(400))`);
         await place.client.raw(`INSERT INTO ${ref('big')} VALUES (1, '${'x'.repeat(390)}')`);
         for (let i = 0; i < (engine.name === 'firebird' ? 14 : 16); i++) await place.client.raw(`INSERT INTO ${ref('big')} SELECT ${q('id')}, ${q('s')} FROM ${ref('big')}`);

         const exporter = createExporter('big');
         // The connection of the dump, as the driver sees it when the server or the network goes away
         exporter.on('progress', ({ op }: { op: string }) => {
            if (op !== 'WRITE') return;
            setTimeout(() => {
               // eslint-disable-next-line @typescript-eslint/no-explicit-any
               const { _connection: connection, _pool: pool, _db: db } = exporter as any;
               if (engine.name === 'pg') connection.connection.stream.destroy();
               else if (engine.name === 'firebird') db.connection._socket.destroy();
               else if (engine.name === 'mssql') pool.pool.used[0]?.resource.socket.destroy();
               else connection.connection.stream.destroy();
            }, 30);
         });
         expect(await run(exporter as never)).toBeTruthy();
         expect(fs.existsSync(file)).toBe(false);
      }, 60000);
   });
}
