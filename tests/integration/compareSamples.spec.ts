/**
 * Comparison of the sample databases (`npm run test:db:samples`), more varied than any scenario written here, and of a
 * schema with a thousand tables. Without the samples (CI) only the second part runs.
 */
import { SchemaDiff } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { getSampleDuckdbFiles, getSampleSqliteFiles, SAMPLE_SQLSERVER_DATABASES } from 'common/libs/testConnections';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadEngine } from '../../src/main/libs/db/EngineRegistry';
import { compareConnections } from '../../src/main/libs/schemaDiff/compareConnections';
import { createClient } from '../helpers/loadedEngines';
import { copy } from './helpers/copy';
import { describeDiff } from './helpers/describeDiff';
import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const DST = 'it_sample_dst';
const TABLES = 1000;

/** The exporter of SQL Server loses these of an index: a defect of the copy, not of the comparison (see compareSchemas.spec.ts) */
const LOST = ['method', 'columns', 'include'];

function withoutKnown (diff: SchemaDiff): SchemaDiff {
   const objects = diff.objects.filter(({ type }) => type === 'table').map(object => {
      const changes = object.changes.filter(({ kind, properties }) => kind !== 'index' || !properties.length || properties.some(({ name }) => !LOST.includes(name)));
      return { ...object, changes, status: changes.length || object.status !== 'change' ? object.status : 'equal' as const };
   });
   return { ...diff, objects };
}

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} samples`, () => {
      const samples: Pick<Place, 'client' | 'schema' | 'close'>[] = [];
      let target: Place;

      const open = async (params: object) => {
         const client = createClient({ client: engine.name, uid: 'sample', params: params as never, poolSize: 2 });
         await client.connect();
         await client.loadServerVersion();
         return client;
      };

      beforeAll(async () => {
         target = await openPlace(engine, DST);
         await target.reset();
         if (engine.name === 'sqlite' || engine.name === 'duckdb') {
            for (const databasePath of engine.name === 'sqlite' ? getSampleSqliteFiles() : getSampleDuckdbFiles()) {
               const client = await open({ databasePath, readonly: true });
               // The views of `reports` are on the tables of another schema: they can't be copied alone
               const schemas = engine.name === 'sqlite' ? ['main'] : (await client.getStructure(new Set()) as { name: string }[]).map(({ name }) => name).filter(name => name !== 'reports');
               samples.push(...schemas.map(schema => ({ client,
                  schema,
                  close: async () => {
                     await client.destroy();
                  } })));
            }
         }
         else if (engine.name === 'mssql') {
            const params = await target.client.getDbConfig();
            for (const database of SAMPLE_SQLSERVER_DATABASES) {
               const client = await open({ ...params, database }).catch((): null => null);
               const schemas = client ? (await client.getStructure(new Set()) as { name: string }[]).map(({ name }) => name).filter(name => ['dbo', 'SalesLT'].includes(name)) : [];
               samples.push(...schemas.map(schema => ({ client,
                  schema,
                  close: async () => {
                     await client.destroy();
                  } })));
            }
         }
         else if (engine.name !== 'firebird') {
            const structure: { name: string }[] = await target.client.getStructure(new Set());
            samples.push(...structure.map(({ name }) => name)
               .filter(name => ['sakila', 'classicmodels', 'world', 'world_x', 'pagila', 'chinook', 'netflix'].includes(name))
               .map(schema => ({ client: target.client, schema, close: async () => null as null })));
         }
      }, 60_000);
      afterAll(async () => {
         for (const sample of samples) await sample.close();
         await target?.close();
      });

      it('have no differences from a copy of their structure', async () => {
         for (const sample of samples) {
            await target.reset();
            const structure = await sample.client.getStructure(new Set([sample.schema]));
            const tables = structure.find(({ name }: { name: string }) => name === sample.schema).tables
               .filter(({ type }: { type: string }) => type === 'table').map(({ name }: { name: string }) => ({ table: name, includeStructure: true, includeContent: false }));
            if (sample.schema === 'SalesLT') { // Its columns have types of another schema, that a copy doesn't create: only read
               const { createSnapshotReader } = await loadEngine(engine.name);
               const snapshot = await createSnapshotReader(sample.client, { tabUid: 's' }).read(sample.schema);
               await sample.client.destroyConnectionToCommit('s');
               expect(snapshot.tables.map(({ name }) => name).sort()).toEqual(tables.map(({ table }: { table: string }) => table).sort());
               expect(describeDiff(compareSchemas(snapshot, JSON.parse(JSON.stringify(snapshot))))).toEqual([]);
               continue;
            }
            // Where the views name their schema a copy doesn't rewrite it
            const isOnlyTables = engine.name === 'mssql' || sample.schema === 'shop';
            const includes = isOnlyTables ? {} : { functions: true, views: true, triggers: true, routines: true, schedulers: true };
            const result = await copy(sample, target, { tables, includes });
            expect(result, sample.schema).toMatchObject({ type: 'end', error: undefined });

            const diff = await compareConnections(sample.client, target.client, { schema: sample.schema, targetSchema: target.schema }, { tabUids: ['s', 't'] });
            expect(diff.objects.length, sample.schema).toBeGreaterThanOrEqual(tables.length);
            expect(describeDiff(isOnlyTables ? withoutKnown(diff) : diff), sample.schema).toEqual([]);
         }
      }, 300_000);
   });
}

for (const engine of getTestEngines().filter(({ name }) => name !== 'firebird')) {
   it(`${engine.name}: a schema with ${TABLES} tables is read in a few seconds`, async () => {
      const place = await openPlace(engine, 'it_diff_big');
      try {
         await place.reset();
         const ref = (table: string) => engine.name === 'sqlite' ? table : `${place.client.dialect.quoteIdentifier(place.schema)}.${table}`;
         for (let i = 0; i < TABLES; i += 100) {
            await place.client.raw(Array.from({ length: 100 }, (_, n) =>
               `CREATE TABLE ${ref(`t${i + n}`)} (id INT NOT NULL PRIMARY KEY, a VARCHAR(50) DEFAULT 'x', b INT, c INT, d INT, e INT, f INT, g INT, h INT, i INT, CHECK (b > 0))`
            ).join(';\n'));
         }
         const engineReader = (await loadEngine(engine.name)).createSnapshotReader(place.client, { tabUid: 'big' });
         const start = performance.now();
         const snapshot = await engineReader.read(place.schema);
         const readTime = performance.now() - start;
         const diff = compareSchemas(snapshot, { ...snapshot, tables: [...snapshot.tables].reverse() });
         const compareTime = performance.now() - start - readTime;
         await place.client.destroyConnectionToCommit('big');
         console.info(`${engine.name}: read ${Math.round(readTime)} ms, compared ${Math.round(compareTime)} ms`);

         expect(diff.objects).toHaveLength(TABLES);
         expect(describeDiff(diff)).toEqual([]);
         expect(readTime).toBeLessThan(15_000);
         expect(compareTime).toBeLessThan(5_000);
      }
      finally {
         await place.close();
      }
   }, 180_000);
}
