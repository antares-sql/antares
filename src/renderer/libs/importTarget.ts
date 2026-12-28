import type { ImportOptions, ScriptSchemas } from 'common/interfaces/importer';

import type { WorkspaceStructure } from '@/stores/workspaces';

/** SQL files the import reads, also compressed */
export const SQL_FILES = [{ name: 'SQL', extensions: ['sql', 'gz', 'zip'] }];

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

/** Options of the destination that are not a schema of the connection: not valid names */
export const NEW_SCHEMA = '\0new';
export const FILE_SCHEMAS = '\0file';

/**
 * Destination proposed once the file is read. Opened from a schema, a file made for another one is never imported
 * without a choice of the user (`''`), unless it creates its own and there is nothing to overwrite. `current`: the one already chosen, kept when only the file changes
 */
export function proposedTarget (structure: Structure, { choice, schemas, creates = [] }: ScriptSchemas, schema?: string, current = ''): string {
   if (choice === 'any' || choice === 'partial')
      return current && current !== FILE_SCHEMAS ? current : initialImportSchema(structure, true, schema);

   if (!schema) return FILE_SCHEMAS;
   const isNew = schemas.every(name => creates.includes(name) && !isNewSchemaTaken(structure, name));
   return isNew || (schemas.length === 1 && schemas[0] === schema) ? FILE_SCHEMAS : '';
}

/** Options of the import for the chosen destination (`schema`: its name, also of a new one) */
export function importDestination (structure: Structure, hasSchemas: boolean, target: string, schema: string, file: ScriptSchemas | null): Pick<ImportOptions, 'schema' | 'destination' | 'skipSchemas' | 'writtenSchemas'> {
   if (!hasSchemas) return { destination: 'file', schema, skipSchemas: [], writtenSchemas: [schema] };

   const schemas = file?.schemas ?? [];
   if (target === FILE_SCHEMAS) {
      // The names without a schema go with the others. It can't be the current one if the file has still to create it
      const current = schemas.length === 1 && targetSchemas(structure).includes(schemas[0]) ? schemas[0] : '';
      return { destination: 'file', schema: current, skipSchemas: [], writtenSchemas: schemas };
   }
   return {
      destination: 'schema',
      schema,
      skipSchemas: file?.choice === 'replaceable' ? schemas : [],
      writtenSchemas: file?.choice === 'partial' ? schemas : []
   };
}
