import { SchemaInfos } from 'common/interfaces/antares';
import { CompareSchemasParams, CompareSchemasProgress, SchemaDiff, SchemaSnapshot } from 'common/interfaces/schemaDiff';
import { areComparable, compareSchemas } from 'common/libs/schemaDiff/compareSchemas';

import { DatabaseClient, hasCapability, requireCapability } from '../db/core/contracts';
import { loadEngine } from '../db/EngineRegistry';

export interface CompareOptions {
   /** Ids of the queries of the source and of the destination, to cancel them */
   tabUids: [string, string];
   signal?: AbortSignal;
   onProgress?: (progress: Omit<CompareSchemasProgress, 'taskId'>) => void;
}

async function checkSchema (client: DatabaseClient, schema: string) {
   const found = (await client.getStructure(new Set()) as (SchemaInfos & { attached?: unknown })[]).find(({ name }) => name === schema);
   if (!found) throw new Error(`"${schema}" doesn't exist`);
   if (found.attached) throw new Error('Attached databases can\'t be compared');
}

/** Differences between the structures of two schemas. It only reads, and never the rows */
export async function compareConnections (source: DatabaseClient, target: DatabaseClient, { schema, targetSchema, options }: Omit<CompareSchemasParams, 'taskId' | 'uid' | 'targetUid'>, { tabUids, signal, onProgress }: CompareOptions): Promise<SchemaDiff> {
   if (!source || !target) throw new Error('Both connections must be open');
   if (!areComparable(source._client, target._client)) throw new Error('The two connections must be of the same type');
   await checkSchema(source, schema);
   await checkSchema(target, targetSchema);
   const [sourceIdentity, targetIdentity] = [
      await requireCapability(source, 'schemaIdentity').getSchemaIdentity({ schema }),
      await requireCapability(target, 'schemaIdentity').getSchemaIdentity({ schema: targetSchema })
   ];
   if (sourceIdentity === targetIdentity) throw new Error('The source and the destination are the same');

   const sides = [
      { side: 'source' as const, client: source, name: schema, tabUid: tabUids[0] },
      { side: 'target' as const, client: target, name: targetSchema, tabUid: tabUids[1] }
   ];
   const stop = () => {
      for (const { client, tabUid } of sides)
         if (hasCapability(client, 'cancelQueries')) Promise.resolve(client.killTabQuery(tabUid)).catch((): null => null);
   };
   signal?.addEventListener('abort', stop);

   try {
      // Both to the end, also if one fails: their connections are closed below
      const snapshots = await Promise.allSettled(sides.map(async ({ side, client, name, tabUid }): Promise<SchemaSnapshot> => {
         const engine = await loadEngine(client._client);
         return await engine.createSnapshotReader(client, { tabUid, signal, onProgress: (done, total) => onProgress?.({ side, done, total }) }).read(name);
      }));
      signal?.throwIfAborted();
      const [first, second] = snapshots.map(result => {
         if (result.status === 'rejected') throw result.reason;
         return result.value;
      });
      return compareSchemas(first, second, options);
   }
   finally {
      signal?.removeEventListener('abort', stop);
      for (const { client, tabUid } of sides) await client.destroyConnectionToCommit(tabUid);
   }
}
