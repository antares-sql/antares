import type { ClientParams } from './antares';
import type { ExportOptions, TableParams } from './exporter';
import type { ImportOptions } from './importer';

export type CopyTable = Pick<TableParams, 'table' | 'includeStructure' | 'includeContent'>;

/** Copy of a schema to another connection */
export interface CopySchemaParams {
   taskId: string;
   uid: string;
   schema: string;
   targetUid: string;
   targetSchema: string;
   /** The destination schema doesn't exist yet: created by the copy */
   isNewSchema?: boolean;
   tables: CopyTable[];
   includes: Record<string, boolean>;
   compatibility?: boolean;
   /** Objects of the destination the user accepted to lose (`conflictKey`): with any other one nothing is written */
   replace?: string[];
}

export type CopyObjectType = 'table' | 'view' | 'function' | 'procedure' | 'trigger' | 'scheduler' | 'sequence';

/** An object of the destination with the name of one to copy */
export interface CopyConflict {
   type: CopyObjectType;
   name: string;
}

export const conflictKey = ({ type, name }: CopyConflict) => `${type} ${name}`;

export interface CopySide {
   client: ClientParams['client'];
   config: ClientParams['params'];
}

/** What the copy task needs: `copy` of the options, with what can't be sent to a thread, is added there */
export interface CopyTaskData {
   source: CopySide;
   target: CopySide;
   tables: TableParams[];
   exportOptions: Omit<ExportOptions, 'copy' | 'outputFile'>;
   importOptions: Omit<ImportOptions, 'copy' | 'file'>;
   excludedTables: string[];
   missingTables: string[];
   existingObjects: string[];
   replacedObjects: string[];
}

export interface CopySchemaResponse {
   cancelled?: boolean;
   /** Nothing was written: the destination already has these */
   conflicts?: CopyConflict[];
}
