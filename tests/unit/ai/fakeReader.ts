import { AiTableDescription, StructureReader } from '../../../src/main/libs/ai/mcp/structureReader';

/** In-memory StructureReader over a list of fully described tables */
export function fakeReader (tables: AiTableDescription[], engine = { client: 'pg' as const, version: 'PostgreSQL 16' }): StructureReader {
   return {
      engine: async () => engine,
      listSchemas: async () => [...new Set(tables.map(t => t.schema))],
      listTables: async schema => tables
         .filter(t => t.schema === schema)
         .map(({ schema, name, type, comment }) => ({ schema, name, type, comment })),
      describeTable: async (schema, name) => tables.find(t => t.schema === schema && t.name.toLowerCase() === name.toLowerCase()) ?? null
   };
}
