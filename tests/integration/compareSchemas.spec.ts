/**
 * Comparison of two schemas on real servers. A schema copied by Antares must have no differences from its source: each
 * one found here would be a false alarm for the user, or something the copy loses.
 */
import { getTestProfile } from 'common/libs/testConnections';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { compareConnections } from './helpers/compare';
import { copy } from './helpers/copy';
import { describeDiff } from './helpers/describeDiff';
import { runIn, scenarios } from './helpers/diffScenarios';
import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const isLegacy = getTestProfile() === 'legacy';
const SRC = 'it_diff_src';
const DST = 'it_diff_dst';

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} comparison`, () => {
      const scenario = scenarios[engine.name];
      let source: Place;
      let target: Place;

      const run = (place: Place, statements: string[]) => runIn(place, engine.name, statements);
      const compare = (from = source, to = target, options = {}) =>
         compareConnections(from.client, to.client, { schema: from.schema, targetSchema: to.schema, options }, { tabUids: ['compare-1', 'compare-2'] });

      beforeAll(async () => {
         source = await openPlace(engine, SRC);
         target = await openPlace(engine, DST);
         await source.reset();
         await target.reset();
         await run(source, scenario.setup);
         expect(await copy(source, target)).toMatchObject({ type: 'end', error: undefined });
         for (const place of [source, target]) await run(place, scenario.both ?? []);
      });
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('a copy has no differences', async () => {
         const diff = await compare();
         expect(diff.objects.flatMap(({ name, changes, properties }) => [...changes, ...properties].map(change => ({ in: name, ...change })))).toEqual([]);
         expect(describeDiff(diff)).toEqual([]);
         expect(diff.ignored).toEqual({ columnOrder: 0, comments: 0, collation: 0, definer: 0, tableOptions: 0 });

         const structure = (await source.client.getStructure(new Set([source.schema]))).find(({ name }: { name: string }) => name === source.schema);
         expect(diff.objects.filter(({ type }) => type === 'table').map(({ name }) => name).sort())
            .toEqual(structure.tables.filter(({ type }: { type: string }) => type === 'table').map(({ name }: { name: string }) => name).sort());
      });

      it('tells what was changed in the destination', async () => {
         await run(target, scenario.changes);
         const lines = describeDiff(await compare());
         expect(lines.sort()).toEqual([...scenario.expected].sort());
      });

      it('answers the opposite the other way round', async () => {
         const lines = describeDiff(await compare(target, source)).filter(line => / (?:create|drop) /.test(line)).map(line => line.replace(/ (create|drop) .*/, ' $1'));
         const opposite = { create: 'drop', drop: 'create' };
         expect(lines.sort()).toEqual(scenario.expected.filter(line => / (?:create|drop) /.test(line))
            .map(line => line.replace(/ (create|drop) .*/, (_, status: 'create' | 'drop') => ` ${opposite[status]}`)).sort());
      });

      it('stops when it\'s cancelled, and refuses a schema that isn\'t there', async () => {
         const controller = new AbortController();
         const steps: number[] = [];
         await expect(compareConnections(source.client, target.client, { schema: source.schema, targetSchema: target.schema }, {
            tabUids: ['compare-1', 'compare-2'],
            signal: controller.signal,
            onProgress: ({ done, total }) => {
               steps.push(done / total);
               controller.abort();
            }
         })).rejects.toThrow();
         expect(steps.length).toBeLessThanOrEqual(2);
         await expect(compare({ ...source, schema: 'it_missing' })).rejects.toThrow('doesn\'t exist');
         await expect(compare(source, source)).rejects.toThrow('are the same');
      });

      if (scenario.badlyCopied) {
         it.fails('what the exporter doesn\'t write well yet is the same in the copy', async () => {
            await source.reset();
            await target.reset();
            await run(source, scenario.badlyCopied);
            expect(await copy(source, target)).toMatchObject({ type: 'end', error: undefined });
            expect(describeDiff(await compare())).toEqual([]);
         });
      }
   });
}

const pg = getTestEngines().find(({ name }) => name === 'pg');
if (pg) {
   it('pg: a view on the table of another schema is not one on its own, an extension can be anywhere', async () => {
      const source = await openPlace(pg, SRC);
      const target = await openPlace(pg, DST);
      try {
         await source.reset();
         await target.reset();
         const { client } = source;
         await client.raw('CREATE EXTENSION IF NOT EXISTS citext SCHEMA public');
         for (const schema of [SRC, DST]) {
            await client.raw(`CREATE TABLE ${schema}.t (id int, c public.citext CHECK (c <> 'x'))`);
            await client.raw(`CREATE VIEW ${schema}.own AS SELECT id FROM ${schema}.t WHERE c = 'a'`);
            await client.raw(`CREATE VIEW ${schema}.wrong AS SELECT id FROM ${SRC}.t`);
         }
         // The schema in use would hide it, if the names were written as it sees them
         await client.use(SRC);
         expect(describeDiff(await compareConnections(client, target.client, { schema: SRC, targetSchema: DST }, { tabUids: ['1', '2'] }))).toEqual(['view wrong change safe definition']);
      }
      finally {
         await target.close();
         await source.close();
      }
   });
}

const [my, maria] = ['mysql', 'maria'].map(name => getTestEngines().find(engine => engine.name === name));
if (my && maria) {
   it('MySQL and MariaDB: the same script gives the same schema', async () => {
      const source = await openPlace(my, SRC);
      const target = await openPlace(maria, DST);
      try {
         for (const place of [source, target]) {
            await place.reset();
            for (const sql of scenarios.maria.setup) await place.client.raw(sql.replace(/\$(?=[a-z`])/gi, () => `\`${place.schema}\`.`), { split: false });
         }
         const diff = await compareConnections(source.client, target.client, { schema: SRC, targetSchema: DST }, { tabUids: ['1', '2'] });
         // MySQL 5.7 has no checks, and in MariaDB 10.3 a JSON column is just a text
         expect(describeDiff(diff)).toEqual(isLegacy
            ? ['table child change safe', '  check positive drop safe', 'table parent change losesData', '  column doc change losesData type']
            : []);
      }
      finally {
         await target.close();
         await source.close();
      }
   });
}
