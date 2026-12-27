import customizations from 'common/customizations';
import { SchemaInfos } from 'common/interfaces/antares';
import { CopySchemaParams } from 'common/interfaces/copy';
import { isConversion } from 'common/libs/conversion/convertSchema';

import { DatabaseClient, requireCapability } from '../db/core/contracts';

type SchemaStructure = SchemaInfos & { attached?: unknown };

export async function readStructure (client: DatabaseClient, schema: string) {
   const structure = await client.getStructure(new Set([schema])) as SchemaStructure[];
   return structure.find(({ name }) => name === schema);
}

/** What is refused in any copy, before anything is read or written. Answers with the two schemas and the chosen tables */
export async function checkCopy (source: DatabaseClient, target: DatabaseClient, params: Pick<CopySchemaParams, 'schema' | 'targetSchema' | 'isNewSchema' | 'tables'> & { includes?: CopySchemaParams['includes'] }) {
   if (!source || !target) throw new Error('Both connections must be open');
   const { schema, targetSchema, isNewSchema, includes = {} } = params;
   if (target.isReadOnly) throw new Error('The connection of the destination is read-only');

   const isConverted = isConversion(customizations[source._client], target._client);
   const tables = params.tables.filter(({ includeStructure, includeContent }) => includeStructure || includeContent);
   if (tables.some(({ includeStructure }) => !includeStructure))
      throw new Error('The content of a table can be copied only with its structure'); // It would be added to the rows already there
   if (!tables.length && (isConverted || !Object.values(includes).some(Boolean))) throw new Error('Nothing to copy');

   const from = await readStructure(source, schema);
   if (!from) throw new Error(`"${schema}" doesn't exist`);
   const to = await readStructure(target, targetSchema);
   if (from.attached || to?.attached) throw new Error('Attached databases can\'t be copied, nor be the destination of a copy');

   if (isNewSchema) {
      if (to) throw new Error(`"${targetSchema}" already exists`);
   }
   else {
      if (!to) throw new Error(`"${targetSchema}" doesn't exist`);
      if (!isConverted) {
         const [sourceIdentity, targetIdentity] = await Promise.all([
            requireCapability(source, 'schemaIdentity').getSchemaIdentity({ schema }),
            requireCapability(target, 'schemaIdentity').getSchemaIdentity({ schema: targetSchema })
         ]);
         if (sourceIdentity === targetIdentity) throw new Error('The source and the destination are the same');
      }
   }

   const missing = tables.find(({ table }) => !from.tables.some(({ name }) => name === table));
   if (missing) throw new Error(`Table "${missing.table}" doesn't exist anymore`);
   return { from, to, tables };
}
