import customizations from 'common/customizations';
import { ClientParams, CollationInfos } from 'common/interfaces/antares';
import { conflictKey, CopyConflict, CopySchemaParams, CopyTaskData } from 'common/interfaces/copy';
import { needsCompatibility } from 'common/libs/copyCompatibility';

import { DatabaseClient, hasCapability, requireCapability } from '../db/core/contracts';
import { loadEngine } from '../db/EngineRegistry';
import { checkCopy, readStructure } from './checkCopy';
import { planCopy, reusedObjects } from './copyPlan';

/** Size of an INSERT, in KiB: the default of the export window */
const INSERT_SIZE = 250;

const serverOf = (client: DatabaseClient) => ({ client: client._client, version: client.serverVersion });

/**
 * Checks a copy and reads what it needs, before anything is written. `conflicts`: objects of the destination with the
 * name of a copied one, that the user didn't accept to lose.
 */
export async function prepareCopy (source: DatabaseClient, target: DatabaseClient, params: CopySchemaParams): Promise<{ conflicts: CopyConflict[] } | { data: CopyTaskData; replaced: CopyConflict[] }> {
   const { schema, targetSchema, includes } = params;
   const { from, to, tables } = await checkCopy(source, target, params);
   const custom = customizations[source._client];
   if (!custom.copyTo.includes(target._client)) throw new Error('This copy needs two databases of the same type');

   const engine = await loadEngine(source._client);
   const isSelected = (table: string) => tables.some(item => item.table === table);
   const sequences = Object.entries(await engine.getSequenceUsers?.(source, schema) ?? {})
      .filter(([, users]) => !users.length || users.some(isSelected))
      .map(([name]) => name);

   const { conflicts, excludedTables, missingTables } = planCopy(
      from,
      to ?? { tables: [] },
      { tables, includes, sequences: tables.length ? sequences : [] },
      source._client
   );
   const accepted = params.replace ?? [];
   if (conflicts.some(conflict => !accepted.includes(conflictKey(conflict)))) return { conflicts };

   const isReplaced = (type: CopyConflict['type'], name: string) =>
      conflicts.some(conflict => conflict.type === type && conflict.name.toLowerCase() === name.toLowerCase());
   if (conflicts.some(({ type }) => type === 'sequence')) {
      for (const [name, users] of Object.entries(await engine.getSequenceUsers(target, targetSchema))) {
         const user = isReplaced('sequence', name) && users.find(table => !isReplaced('table', table));
         if (user) throw new Error(`The sequence "${name}" of the destination is used by its table "${user}", that this copy doesn't replace`);
      }
   }

   await engine.checkPolicies?.(source, target, {
      schema,
      targetSchema,
      tables: tables.filter(({ includeStructure }) => includeStructure).map(({ table }) => table),
      replaced: conflicts.filter(({ type }) => type === 'table').map(({ name }) => name),
      hasFunctions: !!includes.functions
   });

   const shared = to && engine.getSharedObjects ? await engine.getSharedObjects(source, schema) : {};
   // Copied with the functions
   const usedObjects = Object.fromEntries(Object.entries(shared).filter(([name]) => includes.functions || !name.startsWith('aggregate ')));
   const existingObjects = Object.keys(usedObjects).length
      ? reusedObjects(usedObjects, await engine.getSharedObjects(target, targetSchema))
      : [];

   const config = async (client: DatabaseClient) => await requireCapability(client, 'dbConfig').getDbConfig() as ClientParams['params'];
   const copied = tables.map(({ table, includeStructure, includeContent }) => ({
      table,
      includeStructure,
      includeContent,
      includeDropStatement: isReplaced('table', table)
   }));

   return {
      replaced: conflicts,
      data: {
         source: { client: source._client, config: await config(source) },
         target: { client: target._client, config: { ...await config(target), schema: targetSchema } as ClientParams['params'] },
         tables: copied,
         exportOptions: {
            schema,
            includeSchema: false,
            targetSchema: custom.exportTargetSchema ? targetSchema : undefined,
            tables: copied,
            includes,
            outputFormat: 'sql',
            sqlInsertAfter: INSERT_SIZE,
            sqlInsertDivider: 'bytes',
            compatibility: !!params.compatibility || needsCompatibility(serverOf(source), serverOf(target))
         },
         importOptions: {
            uid: params.targetUid,
            type: target._client,
            schema: targetSchema,
            // Nothing can be written outside of the chosen schema
            destination: custom.schemas ? 'schema' : 'file',
            skipSchemas: [],
            writtenSchemas: []
         },
         excludedTables,
         missingTables,
         existingObjects,
         replacedObjects: conflicts.map(conflictKey),
         missingRoles: await engine.getMissingRoles?.(source, schema, target) ?? []
      }
   };
}

/** Creates the destination schema, with the collation of the source one where they have it and the server knows it */
export async function createTargetSchema (source: DatabaseClient, target: DatabaseClient, schema: string, name: string) {
   let collation: string | undefined;
   if (hasCapability(source, 'databaseCollation') && hasCapability(target, 'databaseCollation')) {
      const wanted = await source.getDatabaseCollation({ database: schema }) as string;
      const known = await target.getCollations() as CollationInfos[];
      if (known.some(item => item.collation === wanted)) collation = wanted;
   }
   await requireCapability(target, 'schemas').createSchema({ name, collation });
}

/** Removes the schema created for a copy that didn't end, only if nothing is in it: dropping a schema drops its content */
export async function dropEmptySchema (target: DatabaseClient, name: string) {
   const structure = await readStructure(target, name);
   if (!structure) return;
   const isEmpty = Object.values(structure).every(value => !Array.isArray(value) || !value.length);
   const shared = await (await loadEngine(target._client)).getSharedObjects?.(target, name) ?? {};
   if (isEmpty && !Object.keys(shared).length) await requireCapability(target, 'schemas').dropSchema({ database: name });
}
