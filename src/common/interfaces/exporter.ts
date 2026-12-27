import type { Writable } from 'stream';

import type { TaskWarning } from './tasks';

export interface TableParams {
   table: string;
   includeStructure: boolean;
   includeContent: boolean;
   includeDropStatement: boolean;
}

/** `sql.zip`: an archive with the SQL file in it */
export type ExportFormat = 'sql' | 'sql.gz' | 'sql.zip';

export interface ExportOptions {
   /** Schema the objects are read from */
   schema: string;
   /**
    * The dump creates its schema, if missing, and works in it. Otherwise it goes in the one chosen at import
    * (SQL Server: names are always qualified, the schema is created unless this is false)
    */
   includeSchema?: boolean;
   /** Name of the schema written in the dump, when it has one: the source one by default */
   targetSchema?: string;
   tables: {
      table: string;
      includeStructure: boolean;
      includeContent: boolean;
      includeDropStatement: boolean;
   }[];
   includes: Record<string, boolean>;
   outputFormat: ExportFormat;
   /** Missing in a copy */
   outputFile?: string;
   sqlInsertAfter: number;
   sqlInsertDivider: 'bytes' | 'rows';
   /** Dump for other versions of the server (customization exportCompatibility): no definers, conditional comments... */
   compatibility?: boolean;
   /** Only for a copy to another connection: the dump is run while it's written, and the first error undoes it all */
   copy?: {
      /** Receives the dump, in place of the output file */
      output: Writable;
      /** Tables of the schema the user left out: their triggers are not copied */
      excludedTables: string[];
      /** The ones the destination doesn't have either: no foreign keys to them */
      missingTables: string[];
      /** Types, domains, sequences... the destination already has (`sequence orders_seq`): used, not created again */
      existingObjects: string[];
      /** Objects of the destination the user accepted to lose (`view customers`) */
      replacedObjects: string[];
      /** Tables read with the rows of their partitions */
      mergedTables?: string[];
      /** Something of the source is not in the copy */
      onWarning: (warning: TaskWarning) => void;
   };
}

export interface ExportState {
   totalItems?: number;
   currentItemIndex?: number;
   currentItem?: string;
   op?: string;
   /** Rows written, if known */
   rows?: number;
}
