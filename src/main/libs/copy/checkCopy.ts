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

type CheckedParams = Pick<CopySchemaParams, 'schema' | 'tables'>;

/** The schema to copy or to convert, and its chosen tables. `isConverted`: only the tables go */
export async function checkSource (source: DatabaseClient, { schema, tables: chosen }: CheckedParams, isConverted: boolean, hasIncludes = false) {
   const tables = chosen.filter(({ includeStructure, includeContent }) => includeStructure || includeContent);
   if (tables.some(({ includeStructure }) => !includeStructure))
      throw new Error('The content of a table can be copied only with its structure'); // It would be added to the rows already there
   if (!tables.length && (isConverted || !hasIncludes)) throw new Error('Nothing to copy');

   const from = await readStructure(source, schema);
   if (!from) throw new Error(`"${schema}" doesn't exist`);
   if (from.attached) throw new Error('Attached databases can\'t be copied');
   const missing = tables.find(({ table }) => !from.tables.some(({ name }) => name === table));
   if (missing) throw new Error(`Table "${missing.table}" doesn't exist anymore`);
   return { from, tables };
}

/** What is refused in any copy, before anything is read or written. Answers with the two schemas and the chosen tables */
export async function checkCopy (source: DatabaseClient, target: DatabaseClient, params: Pick<CopySchemaParams, 'schema' | 'targetSchema' | 'isNewSchema' | 'tables'> & { includes?: CopySchemaParams['includes'] }) {
   if (!source || !target) throw new Error('Both connections must be open');
   const { schema, targetSchema, isNewSchema, includes = {} } = params;
   if (target.isReadOnly) throw new Error('The connection of the destination is read-only');

   const isConverted = isConversion(customizations[source._client], target._client);
   const { from, tables } = await checkSource(source, params, isConverted, Object.values(includes).some(Boolean));
   const to = await readStructure(target, targetSchema);
   if (to?.attached) throw new Error('Attached databases can\'t be the destination of a copy');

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

   return { from, to, tables };
}
