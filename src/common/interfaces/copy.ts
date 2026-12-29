import type { ClientCode, ClientParams } from './antares';
import type { ConversionChoices, ConversionPreview, ConvertedTable, ModelTable, SchemaFacts } from './conversion';
import type { ExportOptions, TableParams } from './exporter';
import type { ImportOptions } from './importer';

export type CopyTable = Pick<TableParams, 'table' | 'includeStructure' | 'includeContent'>;

/** Database file a copy creates, as its destination */
export interface NewDatabaseFile { client: ClientCode; databasePath: string }

/** Copy of a schema to another connection */
export interface CopySchemaParams {
   taskId: string;
   uid: string;
   schema: string;
   targetUid: string;
   targetSchema: string;
   /** Instead of a connection that is open: `targetUid` is the one it could be saved with, the schemas are chosen by the copy */
   newFile?: NewDatabaseFile;
   /** The destination schema doesn't exist yet: created by the copy */
   isNewSchema?: boolean;
   tables: CopyTable[];
   includes: Record<string, boolean>;
   compatibility?: boolean;
   /** Objects of the destination the user accepted to lose (`conflictKey`): with any other one nothing is written */
   replace?: string[];
   /** To another engine: what the rows told to `preview-copy`, and the choices of the user */
   facts?: SchemaFacts;
   choices?: ConversionChoices;
}

/** What a copy to another engine would do. `targetClient`: for an SQL or a database file, no connection is involved */
export type PreviewCopyParams = Omit<CopySchemaParams, 'includes' | 'compatibility' | 'replace' | 'facts' | 'targetUid' | 'targetSchema' | 'newFile'> &
   Partial<Pick<CopySchemaParams, 'targetUid' | 'targetSchema'>> & { targetClient?: ClientCode };
/** `isReadingRows`: of the tables whose structure is not enough, the longest part */
export interface PreviewCopyProgress { taskId: string; done: number; total: number; table: string; isReadingRows: boolean }
export type PreviewCopyResponse = ConversionPreview | { cancelled: true };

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
   missingRoles: string[];
}

/** A table of the destination to drop, with the names of its foreign keys and the tables they refer to */
export interface ReplacedTable { name: string; foreigns: { name: string; refTable: string }[] }

/** What the task of a copy to another engine needs (`SchemaWriter` writes the SQL) */
export interface DataCopyTaskData {
   source: CopySide;
   target: CopySide;
   conversion: {
      schema: string;
      targetSchema: string;
      /** Tables as they are in the source, and as they will be in the destination, in the order they are written */
      model: ModelTable[];
      tables: ConvertedTable[];
      /** Copied without their rows */
      emptyTables: string[];
      replaced: ReplacedTable[];
      /** Sequences that only number the replaced tables */
      replacedSequences: string[];
      /** MySQL: collation of the destination schema, if it can have any character */
      collation?: string;
   };
}

export interface CopySchemaResponse {
   cancelled?: boolean;
   /** Nothing was written: the destination already has these */
   conflicts?: CopyConflict[];
}
