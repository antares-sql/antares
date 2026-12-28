/** Migration scripts of the sample databases (`npm run test:db:samples`): they create a schema like them, change it and empty it */
import { SAMPLE_SQLSERVER_DATABASES } from 'common/libs/testConnections';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import customizations from '../../src/common/customizations';
import { createClient } from '../helpers/loadedEngines';
import { getTestEngines } from './helpers/engines';
import { differences, migrate } from './helpers/migrate';
import { openPlace, Place } from './helpers/places';

const NAMES = ['sakila', 'classicmodels', 'world', 'world_x', 'pagila', 'chinook', 'netflix'];
const ALL = { comments: true, collation: true, tableOptions: true };

for (const engine of getTestEngines().filter(({ name }) => customizations[name].schemaMigration)) {
   describe.sequential(`${engine.name} migration of the samples`, () => {
      const samples: Pick<Place, 'client' | 'schema'>[] = [];
      let target: Place;
      let empty: Place;

      beforeAll(async () => {
         target = await openPlace(engine, 'it_mig_sample');
         empty = await openPlace(engine, 'it_mig_empty');
         await empty.reset();
         if (engine.name === 'mssql') {
            const params = await target.client.getDbConfig();
            // The two schemas of AdventureWorksLT need each other
            for (const database of SAMPLE_SQLSERVER_DATABASES.filter(name => name !== 'AdventureWorksLT')) {
               const client = createClient({ client: 'mssql', uid: database, params: { ...params, database } as never, poolSize: 2 });
               if (!await client.connect().then(() => true, () => false)) continue;
               await client.loadServerVersion();
               samples.push({ client, schema: 'dbo' });
            }
         }
         else {
            const structure: { name: string }[] = await target.client.getStructure(new Set());
            samples.push(...structure.filter(({ name }) => NAMES.includes(name)).map(({ name }) => ({ client: target.client, schema: name })));
         }
      }, 60_000);
      afterAll(async () => {
         for (const client of new Set(samples.map(sample => sample.client))) if (client !== target.client) await client.destroy();
         await target?.close();
         await empty?.close();
      });

      it('creates all of it, then empties the schema', async () => {
         for (const sample of samples) {
            await target.reset();
            // Partitioned tables can't be created by a script, with the views on them
            const partitioned = engine.name === 'pg' && sample.schema === 'pagila' && /payment|sales_by|rental_by_category/;
            await migrate(sample, target, { options: ALL, hasBlocked: !!partitioned }).catch(error => {
               throw new Error(`${sample.schema}: ${error.message} ${error.actual ?? ''}`);
            });
            expect((await differences(sample, target, ALL)).filter(line => !partitioned || !partitioned.test(line)), sample.schema).toEqual([]);
            await migrate(empty, target).catch(error => {
               throw new Error(`${sample.schema}, emptied: ${error.message}`);
            });
            expect(await differences(empty, target), sample.schema).toEqual([]);
         }
      }, 180_000);
   });
}
