import { SchemaInfos } from 'common/interfaces/antares';
import { CompareSchemasParams, CompareSchemasProgress, SchemaSnapshot, SnapshotPair } from 'common/interfaces/schemaDiff';
import { areComparable } from 'common/libs/schemaDiff/compareSchemas';

import { DatabaseClient, hasCapability, requireCapability } from '../db/core/contracts';
import { loadEngine } from '../db/EngineRegistry';

export interface ReadOptions {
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

/** Structures of two schemas to compare. It only reads, and never the rows */
export async function readSchemas (sourceClient: DatabaseClient, targetClient: DatabaseClient, { schema, targetSchema }: Pick<CompareSchemasParams, 'schema' | 'targetSchema'>, { tabUids, signal, onProgress }: ReadOptions): Promise<SnapshotPair> {
   if (!sourceClient || !targetClient) throw new Error('Both connections must be open');
   if (!areComparable(sourceClient._client, targetClient._client)) throw new Error('The two connections must be of the same type');
   await checkSchema(sourceClient, schema);
   await checkSchema(targetClient, targetSchema);
   const [sourceIdentity, targetIdentity] = [
      await requireCapability(sourceClient, 'schemaIdentity').getSchemaIdentity({ schema }),
      await requireCapability(targetClient, 'schemaIdentity').getSchemaIdentity({ schema: targetSchema })
   ];
   if (sourceIdentity === targetIdentity) throw new Error('The source and the destination are the same');

   const sides = [
      { side: 'source' as const, client: sourceClient, name: schema, tabUid: tabUids[0] },
      { side: 'target' as const, client: targetClient, name: targetSchema, tabUid: tabUids[1] }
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
      const [source, target] = snapshots.map(result => {
         if (result.status === 'rejected') throw result.reason;
         return result.value;
      });
      return { source, target };
   }
   finally {
      signal?.removeEventListener('abort', stop);
      for (const { client, tabUid } of sides) await client.destroyConnectionToCommit(tabUid);
   }
}
