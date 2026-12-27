import type { WorkspaceStructure } from '@/stores/workspaces';

type Structure = Pick<WorkspaceStructure, 'name' | 'tables' | 'attached'>[];

/** Schemas an SQL file can be imported into: not the ones of attached databases, the import works on the connected one */
export const targetSchemas = (structure: Structure) => structure.filter(({ attached }) => !attached).map(({ name }) => name);

/**
 * Destination proposed when the import opens: the schema it was opened from, empty if the user has to choose.
 * Without schemas (a database is a file) it's always the open database.
 */
export function initialImportSchema (structure: Structure, hasSchemas: boolean, schema?: string): string {
   const schemas = targetSchemas(structure);
   if (!hasSchemas) return schemas[0] ?? '';
   return schemas.includes(schema) ? schema : '';
}

/** Tables, not views, of a loaded schema */
export const schemaTablesCount = (structure: Structure, schema: string) =>
   structure.find(({ name }) => name === schema)?.tables.filter(({ type }) => type === 'table').length ?? 0;

export const isNewSchemaTaken = (structure: Structure, schema: string) => structure.some(({ name }) => name === schema.trim());
