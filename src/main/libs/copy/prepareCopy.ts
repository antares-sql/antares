import customizations from 'common/customizations';
import { ClientParams, CollationInfos, SchemaInfos } from 'common/interfaces/antares';
import { conflictKey, CopyConflict, CopySchemaParams, CopyTaskData } from 'common/interfaces/copy';
import { needsCompatibility } from 'common/libs/copyCompatibility';

import { DatabaseClient, hasCapability, requireCapability } from '../db/core/contracts';
import { loadEngine } from '../db/EngineRegistry';
import { planCopy, reusedObjects } from './copyPlan';

type SchemaStructure = SchemaInfos & { attached?: unknown };

/** Size of an INSERT, in KiB: the default of the export window */
const INSERT_SIZE = 250;

async function readStructure (client: DatabaseClient, schema: string) {
   const structure = await client.getStructure(new Set([schema])) as SchemaStructure[];
   return structure.find(({ name }) => name === schema);
}

const serverOf = (client: DatabaseClient) => ({ client: client._client, version: client.serverVersion });

/**
 * Checks a copy and reads what it needs, before anything is written. `conflicts`: objects of the destination with the
 * name of a copied one, that the user didn't accept to lose.
 */
export async function prepareCopy (source: DatabaseClient, target: DatabaseClient, params: CopySchemaParams): Promise<{ conflicts: CopyConflict[] } | { data: CopyTaskData; replaced: CopyConflict[] }> {
   if (!source || !target) throw new Error('Both connections must be open');
   const { schema, targetSchema, isNewSchema, includes } = params;
   const custom = customizations[source._client];
   if (!custom.copyTo.includes(target._client)) throw new Error('A copy needs two databases of the same type');
   if (target.isReadOnly) throw new Error('The connection of the destination is read-only');

   const tables = params.tables.filter(({ includeStructure, includeContent }) => includeStructure || includeContent);
   if (tables.some(({ includeStructure }) => !includeStructure))
      throw new Error('The content of a table can be copied only with its structure'); // It would be added to the rows already there
   if (!tables.length && !Object.values(includes).some(Boolean)) throw new Error('Nothing to copy');

   const from = await readStructure(source, schema);
   if (!from) throw new Error(`"${schema}" doesn't exist`);
   const to = await readStructure(target, targetSchema);
   if (from.attached || to?.attached) throw new Error('Attached databases can\'t be copied, nor be the destination of a copy');

   if (isNewSchema) {
      if (to) throw new Error(`"${targetSchema}" already exists`);
   }
   else {
      if (!to) throw new Error(`"${targetSchema}" doesn't exist`);
      const [sourceIdentity, targetIdentity] = await Promise.all([
         requireCapability(source, 'schemaIdentity').getSchemaIdentity({ schema }),
         requireCapability(target, 'schemaIdentity').getSchemaIdentity({ schema: targetSchema })
      ]);
      if (sourceIdentity === targetIdentity) throw new Error('The source and the destination are the same');
   }

   const missing = tables.find(({ table }) => !from.tables.some(({ name }) => name === table));
   if (missing) throw new Error(`Table "${missing.table}" doesn't exist anymore`);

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
         replacedObjects: conflicts.map(conflictKey)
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
