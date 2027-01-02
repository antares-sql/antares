import { ClientCode } from './antares';

export interface SnapshotColumn {
   name: string;
   /** With its length: VARCHAR(50) */
   type: string;
   nullable: boolean;
   default?: string;
   /** How its values are numbered: AUTO_INCREMENT, IDENTITY(1,1), BY DEFAULT... */
   autoIncrement?: string;
   generated?: { expression: string; stored: boolean };
   onUpdate?: string;
   charset?: string;
   collation?: string;
   comment?: string;
   /** Other attributes, as text: INVISIBLE, SPARSE... */
   extra?: string;
}

export interface SnapshotIndexPart {
   column?: string;
   expression?: string;
   /** Only the first characters */
   prefix?: number;
   /** DESC, operator class, collation... */
   modifiers?: string;
}

export interface SnapshotIndex {
   name: string;
   type: 'PRIMARY' | 'UNIQUE' | 'INDEX';
   parts: SnapshotIndexPart[];
   /** BTREE, FULLTEXT, gin, CLUSTERED... */
   method?: string;
   include?: string[];
   where?: string;
   /** Made by a constraint of the table, not by a CREATE INDEX */
   isConstraint?: boolean;
   /** The server says it chose the name. Where it doesn't, it's told by how the name is made */
   isGeneratedName?: boolean;
   extra?: string;
   comment?: string;
}

export interface SnapshotForeign {
   name: string;
   columns: string[];
   /** Only if it's not the one of the table */
   refSchema?: string;
   refTable: string;
   refColumns: string[];
   onUpdate: string;
   onDelete: string;
   isGeneratedName?: boolean;
   extra?: string;
}

export interface SnapshotCheck {
   name: string;
   clause: string;
   isGeneratedName?: boolean;
   extra?: string;
}

export interface SnapshotTable {
   name: string;
   columns: SnapshotColumn[];
   indexes: SnapshotIndex[];
   foreigns: SnapshotForeign[];
   checks: SnapshotCheck[];
   comment?: string;
   /** What changes how the table works: STRICT, UNLOGGED, temporary... */
   properties?: Record<string, string>;
   /** Storage: engine, row format, fill factor... */
   options?: Record<string, string>;
}

export type SnapshotObjectType = 'type' | 'domain' | 'sequence' | 'exception' | 'function' | 'procedure' | 'aggregate' |
   'view' | 'materializedView' | 'trigger' | 'scheduler' | 'synonym';

export interface SnapshotObject {
   type: SnapshotObjectType;
   name: string;
   /** Types of the arguments, where functions of the same name can have different ones */
   signature?: string;
   /** Table of a trigger */
   table?: string;
   definition: string;
   definer?: string;
   comment?: string;
   /** What is not in the definition: disabled, SQL mode, indexes of a materialized view... */
   properties?: Record<string, string>;
   /** Comments of the indexes of a view, empty for the ones without. They are not compared: a script that creates the indexes again keeps them */
   indexComments?: Record<string, string>;
}

export type SnapshotNoticeCode = 'partitions' | 'inheritance' | 'extensions' | 'foreignTables' | 'virtualTables' | 'rules' | 'policies' | 'functions' | 'packages' |
   'tableTypes' | 'unreadable' | 'external';

export interface SnapshotNotice {
   code: SnapshotNoticeCode;
   names: string[];
}

/**
 * Structure of a schema at a given time, with the texts as the server writes them: nothing is normalised here, so it can
 * be saved and compared later. Only plain data (JSON).
 */
export interface SchemaSnapshot {
   /** Version of this format, for the ones saved to a file */
   format: 1;
   client: ClientCode;
   /** Version of the server, empty if unknown */
   version: string;
   name: string;
   /** Whether names that differ only for the case are different ones */
   caseSensitive: { objects: boolean; columns: boolean };
   tables: SnapshotTable[];
   objects: SnapshotObject[];
   /** What is in the schema but not in the snapshot */
   notices: SnapshotNotice[];
   /** Names of what the extensions installed, by schema: the same extension can be in another schema elsewhere */
   extensionNames?: Record<string, string[]>;
}

/** Differences that are not shown unless the user asks for them: how many there are is always told */
export interface DiffOptions {
   columnOrder: boolean;
   comments: boolean;
   /** Character sets and collations */
   collation: boolean;
   definer: boolean;
   tableOptions: boolean;
}

/** What has to be done to the destination to make it like the source */
export type DiffStatus = 'create' | 'change' | 'drop' | 'equal';

/** `mayFail`: the rows can refuse it. `losesData`: the content of the destination is deleted or changed */
export type DiffRisk = 'safe' | 'mayFail' | 'losesData';

export type DiffRiskReason = 'nulls' | 'missingValues' | 'duplicates' | 'orphans' | 'invalidRows' | 'shorterType' | 'encoding' | 'inUse' | 'tableRebuilt' |
   'dropTable' | 'dropColumn' | 'lossyConversion' | 'replacedValues';

export interface DiffProperty {
   /** Name of a field of the snapshot (type, nullable, definition...), or of one of its `properties` */
   name: string;
   source: string | null;
   target: string | null;
}

export type DiffItem = SnapshotColumn | SnapshotIndex | SnapshotForeign | SnapshotCheck;

export interface DiffChange {
   kind: 'column' | 'index' | 'foreign' | 'check' | 'table';
   status: Exclude<DiffStatus, 'equal'>;
   /** In the source, or in the destination for what is only there */
   name: string;
   targetName?: string;
   /** What is in the source and in the destination. Nothing for the table itself */
   source?: DiffItem;
   target?: DiffItem;
   properties: DiffProperty[];
   risk: DiffRisk;
   reasons: DiffRiskReason[];
}

export interface DiffObject {
   type: 'table' | SnapshotObjectType;
   name: string;
   /** In the destination, if it's written in another way */
   targetName?: string;
   signature?: string;
   table?: string;
   source?: SnapshotTable | SnapshotObject;
   target?: SnapshotTable | SnapshotObject;
   status: DiffStatus;
   risk: DiffRisk;
   reasons: DiffRiskReason[];
   /** Changes of a table */
   changes: DiffChange[];
   /** Changes of the other objects */
   properties: DiffProperty[];
}

export interface DiffSide {
   client: ClientCode;
   version: string;
   schema: string;
   notices: SnapshotNotice[];
}

export interface SchemaDiff {
   source: DiffSide;
   target: DiffSide;
   objects: DiffObject[];
   /** How many differences each option hides */
   ignored: Record<keyof DiffOptions, number>;
}

/** Two things with different names that the user says are the same one */
/** Of the source and of the destination. The window compares them: other options, or the opposite direction, need no other reading */
export interface SnapshotPair {
   source: SchemaSnapshot;
   target: SchemaSnapshot;
}

export interface DiffRename {
   kind: 'table' | 'column';
   /** Table of a column, with its name in the source */
   table?: string;
   /** In the destination */
   from: string;
   /** In the source */
   to: string;
}

/** What the rows already there get in a new required column without a default: an SQL value, or the column accepts NULL */
export type ColumnFill = { value: string } | { nullable: true };

/** What the user wants in the script */
export interface MigrationChoices {
   /** Keys of the differences (`migrationItems()`) */
   selected: string[];
   renames: DiffRename[];
   /** By key of the column */
   fills: Record<string, ColumnFill>;
}

export interface MigrationParams {
   taskId: string;
   targetUid: string;
   snapshots: SnapshotPair;
   options: DiffOptions;
   choices: MigrationChoices;
   /** Of the two schemas, for the comments of the script */
   labels: { source: string; target: string };
}

/** `changed`: objects of the destination that are not the ones of the comparison anymore, there is no script */
export type MigrationResponse = { script: string } | { changed: string[] } | { cancelled: true };

/** How many rows of the destination a risk of a difference is about. Never their values */
export interface DataCheck {
   reason: DiffRiskReason;
   /** null: it can't be counted before the change */
   rows: number | null;
   /** The server accepts them anyway */
   isTolerated?: true;
}

/** By key of the difference (`changeKey()`, or `objectKey()` for a whole table) */
export type DataChecks = Record<string, DataCheck[]>;

export interface CheckRowsParams {
   taskId: string;
   targetUid: string;
   snapshots: SnapshotPair;
   options: DiffOptions;
   renames: DiffRename[];
}

export interface CheckRowsProgress {
   taskId: string;
   done: number;
   total: number;
}

export type CheckRowsResponse = { checks: DataChecks } | { cancelled: true };

export interface CompareSchemasParams {
   taskId: string;
   uid: string;
   schema: string;
   targetUid: string;
   targetSchema: string;
}

export interface CompareSchemasProgress {
   taskId: string;
   side: 'source' | 'target';
   done: number;
   total: number;
}

export type CompareSchemasResponse = SnapshotPair | { cancelled: true };
