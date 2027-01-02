/**
 * SQL SECURITY of Firebird 4+ says with whose privileges the code and the tables work: a copy or a migration that loses it
 * would run them with the ones of somebody else.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getEngine } from '../helpers/loadedEngines';
import { copy } from './helpers/copy';
import { getTestEngines } from './helpers/engines';
import { differences, migrate, scriptFor } from './helpers/migrate';
import { openPlace, Place } from './helpers/places';

const KINDS = ['DEFINER', 'INVOKER', ''];
const clause = (security: string, before = ' ') => security && `${before}SQL SECURITY ${security}`;

/** One object of each type, with the values shifted by `shift`: each one goes from every value to every other */
const objects = (shift: number) => KINDS.flatMap((_, i) => {
   const security = KINDS[(i + shift) % KINDS.length];
   return [
      `CREATE TABLE T${i} (ID INTEGER)${clause(security)}`,
      `CREATE GLOBAL TEMPORARY TABLE G${i} (ID INTEGER) ON COMMIT PRESERVE ROWS${clause(security, ', ')}`,
      `CREATE PROCEDURE P${i} (A INTEGER) RETURNS (N INTEGER)${clause(security)} AS BEGIN N = A; SUSPEND; END`,
      `CREATE PROCEDURE Q${i}${clause(security)} AS BEGIN EXIT; END`,
      `CREATE TRIGGER TR${i} FOR T${i} ACTIVE BEFORE INSERT POSITION 0${clause(security)} AS BEGIN NEW.ID = 1; END`,
      `CREATE TRIGGER DB${i} INACTIVE ON CONNECT POSITION 0${clause(security)} AS BEGIN EXIT; END`
   ];
});

const expected = (shift: number) => Object.fromEntries(KINDS.flatMap((_, i) => ['T', 'G', 'P', 'Q', 'TR', 'DB'].map(name => [`${name}${i}`, KINDS[(i + shift) % KINDS.length]])).sort());

for (const engine of getTestEngines().filter(({ name }) => name === 'firebird')) {
   describe.sequential('firebird SQL SECURITY', () => {
      let source: Place;
      let target: Place;
      let isSupported: boolean;

      const run = async (place: Place, statements: string[]) => {
         for (const sql of statements) await place.client.raw(sql, { split: false });
      };
      const securities = async (place: Place) => {
         const of = (table: string, name: string) => `SELECT TRIM(${name}) AS "name", RDB$SQL_SECURITY AS "security" FROM ${table} WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0`;
         const { rows } = await place.client.raw([
            of('RDB$RELATIONS', 'RDB$RELATION_NAME'), of('RDB$PROCEDURES', 'RDB$PROCEDURE_NAME'), of('RDB$TRIGGERS', 'RDB$TRIGGER_NAME')
         ].join(' UNION ALL '), { split: false });
         const text = (value: boolean | null) => value === null ? '' : value ? 'DEFINER' : 'INVOKER';
         return Object.fromEntries(rows.map(({ name, security }: { name: string; security: boolean | null }) => [name, text(security)]).sort());
      };

      beforeAll(async () => {
         source = await openPlace(engine, 'it_sec_src');
         target = await openPlace(engine, 'it_sec_dst');
         await source.reset();
         isSupported = source.client.isServerVersionInRange({ minVersion: '4.0' });
         if (isSupported) await run(source, objects(0));
      });
      beforeEach(() => target.reset());
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('is kept by a dump', async ({ skip }) => {
         if (!isSupported) skip();
         expect(await securities(source)).toEqual(expected(0));
         expect(await copy(source, target)).toEqual({ type: 'end', error: undefined, warnings: [] });
         expect(await securities(target)).toEqual(Object.fromEntries(Object.entries(expected(0)).filter(([name]) => !name.startsWith('G'))));

         // The app doesn't list the temporary tables: only the statement
         const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-security-'));
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         const exporter: any = await getEngine(engine.name).createExporter(source.client, [], { schema: source.schema, outputFile: path.join(dir, 'unused.sql'), includes: {} } as never);
         await exporter.prepare();
         try {
            for (const i of [0, 1, 2]) await run(target, [await exporter.getCreateTable(`G${i}`)]);
         }
         finally {
            await exporter.cleanup();
            exporter._outputFileStream?.destroy();
            await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10 });
         }
         expect(await securities(target)).toEqual(expected(0));
      });

      it('is kept by a migration to an empty database', async ({ skip }) => {
         if (!isSupported) skip();
         await migrate(source, target);
         expect(await securities(target)).toEqual(expected(0));
      });

      it.for([1, 2])('is compared, and changed by a migration (%i)', async (shift, { skip }) => {
         if (!isSupported) skip();
         await run(target, objects(shift));
         const changed = (await differences(source, target)).flatMap((difference): string[] => /\b(?:TR|DB|[TGPQ])\d/.exec(difference) ?? []);
         expect([...new Set(changed)].sort()).toEqual(Object.keys(expected(0)));
         await migrate(source, target);
         expect(await securities(target)).toEqual(expected(0));
         expect(await differences(source, target)).toEqual([]);
      });

      it('is removed also from a trigger that changes its code', async ({ skip }) => {
         if (!isSupported) skip();
         await run(target, [...objects(0), 'CREATE OR ALTER TRIGGER TR2 FOR T2 ACTIVE BEFORE INSERT POSITION 3 SQL SECURITY DEFINER AS BEGIN NEW.ID = 2; END']);
         await migrate(source, target);
         expect(await securities(target)).toEqual(expected(0));
         expect(await differences(source, target)).toEqual([]);
      });

      it('of a table that is left out stays as it is', async ({ skip }) => {
         if (!isSupported) skip();
         await run(target, objects(1));
         const { script } = await scriptFor(source, target, { except: label => /^table T0/.test(label) });
         expect(script).not.toMatch(/ALTER TABLE "T0"/);
         expect(script).toMatch(/ALTER TABLE "T1"/);
      });
   });
}
