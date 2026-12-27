export interface TableParams {
   table: string;
   includeStructure: boolean;
   includeContent: boolean;
   includeDropStatement: boolean;
}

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
   outputFormat: 'sql' | 'sql.zip';
   outputFile: string;
   sqlInsertAfter: number;
   sqlInsertDivider: 'bytes' | 'rows';
   /** Dump for other versions of the server (customization exportCompatibility): no definers, conditional comments... */
   compatibility?: boolean;
}

export interface ExportState {
   totalItems?: number;
   currentItemIndex?: number;
   currentItem?: string;
   op?: string;
}
