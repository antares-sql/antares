/*
 * Background tasks (exports, imports, copies): one registry in the main process, mirrored by the renderer store `tasks`.
 * Dialogs, the side bar, the explorer and the menus all read from it.
 */

export type TaskKind = 'export' | 'import-sql' | 'import-file' | 'parquet-export' | 'export-rows' | 'copy';

export type TaskStatus = 'running' | 'completed' | 'cancelled' | 'error';

/**
 * How a task uses an element: what it allows the rest of the app to do with it.
 * - `import-table`: rows written into a table
 * - `import-schema`: a SQL script run in a schema
 * - `export`: tables read
 */
export type BusyUse = 'import-table' | 'import-schema' | 'export';

export interface BusyElement {
   uid: string;
   schema: string;
   /** Missing: the whole schema */
   table?: string;
   use: BusyUse;
}

export interface TaskProgress {
   /** 0-100, missing when the total isn't known */
   percentage?: number;
   /** Operation in progress, as reported by the task (e.g. FETCH, WRITE) */
   op?: string;
   /** Item in progress, e.g. the table being exported */
   item?: string;
   /** Statements run by a SQL import */
   queryCount?: number;
   /** Rows processed */
   rows?: number;
}

export interface TaskError {
   time: string;
   message: string;
}

/** What a copy left out or could not adapt: texts in `tasks.warnings` */
export type TaskWarning =
   | { code: 'foreignKeySkipped'; table: string; refTable: string }
   | { code: 'foreignKeyToMissing'; table: string; refTable: string }
   | { code: 'schemaInCode'; name: string; schema: string }
   | { code: 'partitionDetached'; table: string; partition: string }
   | { code: 'partitionMissing'; table: string; partition: string }
   | { code: 'indexSkipped'; table: string; index: string; type: string }
   | { code: 'policyRoleMissing'; table: string; policy: string; role: string }
   | { code: 'policiesUnknown'; schema: string }
   | { code: 'moduleSkipped'; name: string; type: string }
   | { code: 'objectSkipped'; name: string; type: string }
   | { code: 'externalRows'; table: string; file: string };

export interface TaskInfo {
   id: string;
   kind: TaskKind;
   /** Connection */
   uid: string;
   /** Connection written by a copy, `uid` is the one it reads */
   targetUid?: string;
   /** Database file created by a copy: `targetUid` is not a saved connection yet */
   targetFile?: string;
   /** Schema written by a copy */
   targetSchema?: string;
   schema?: string;
   /** Tables involved, for the label */
   tables?: string[];
   /** File read or written */
   file?: string;
   /** Runs in the open transaction of a query tab (manual commit) */
   tabTransaction?: boolean;
   status: TaskStatus;
   progress: TaskProgress;
   /** Errors collected while running (e.g. failed statements of a SQL import) */
   errors: TaskError[];
   warnings?: TaskWarning[];
   /** Why it failed */
   error?: string;
   startedAt: number;
   endedAt?: number;
   busy: BusyElement[];
}

export type NewTask = Pick<TaskInfo, 'kind' | 'uid' | 'targetUid' | 'targetFile' | 'targetSchema' | 'schema' | 'tables' | 'file' | 'tabTransaction' | 'busy'> & { id?: string };
