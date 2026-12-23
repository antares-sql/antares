import { BusyUse, TaskInfo } from 'common/interfaces/tasks';

import { StatementInfo } from './sqlStatementSummary';

/**
 * Elements in use by a background task: the actions that would break it are not available. Only inside Antares:
 * it's not a lock of the database and doesn't protect from other programs. Main process and renderer share it.
 */

/** What the user wants to do with an element */
export type BusyAction =
   /** Change the structure of a table (columns, indexes, keys...) */
   | 'alter'
   | 'rename'
   | 'truncate'
   | 'drop'
   /** Insert, change or delete rows */
   | 'edit-rows'
   | 'alter-schema'
   | 'drop-schema'
   | 'read';

export interface BusyTarget {
   uid: string;
   schema: string;
   /** Missing for the actions on the schema */
   table?: string;
}

/** Actions refused on each element, by the use the task makes of it */
const BLOCKED: Record<BusyUse, { table: BusyAction[]; schema: BusyAction[] }> = {
   // Rows written into a table: everything but reading it
   'import-table': { table: ['alter', 'rename', 'truncate', 'drop', 'edit-rows'], schema: ['drop-schema'] },
   // A script run in a schema: the schema and all its tables
   'import-schema': { table: ['alter', 'rename', 'truncate', 'drop', 'edit-rows'], schema: ['alter-schema', 'drop-schema'] },
   // Tables read: their rows can change, not their structure
   export: { table: ['alter', 'rename', 'truncate', 'drop'], schema: ['drop-schema'] }
};

/** The running task that makes the action unavailable on the target, null if it's available */
export function blockingTask (tasks: TaskInfo[], target: BusyTarget, action: BusyAction): TaskInfo | null {
   if (action === 'read') return null;

   for (const task of tasks) {
      if (task.status !== 'running') continue;

      for (const element of task.busy) {
         if (element.uid !== target.uid || element.schema !== target.schema) continue;
         const blocked = BLOCKED[element.use];

         if (target.table === undefined) {
            if (blocked.schema.includes(action)) return task;
         }
         // A busy schema covers all its tables, a busy table only itself
         else if ((element.table === undefined || element.table === target.table) && blocked.table.includes(action))
            return task;
      }
   }

   return null;
}

/** Statement kinds that change the structure of what they name, with the action they are */
const STRUCTURE_ACTIONS: Partial<Record<StatementInfo['kind'], BusyAction>> = { drop: 'drop', alter: 'alter', truncate: 'truncate' };

/**
 * A statement of SQL written by hand or by the AI agent that changes the structure of an element in use:
 * not blocked (the database decides), the user confirms it first. Rows are never checked.
 * `schema`: the schema of the tab, for names written without one
 */
export function busyStatement (infos: StatementInfo[], tasks: TaskInfo[], uid: string, schema: string | null): { task: TaskInfo; object: string } | null {
   for (const info of infos) {
      const action = STRUCTURE_ACTIONS[info.kind];
      if (!action || !info.object) continue;

      let target: BusyTarget;
      if (['schema', 'database'].includes(info.objectType)) {
         if (info.kind !== 'drop') continue;
         target = { uid, schema: info.object };
      }
      else {
         const parts = info.object.split('.');
         const table = parts.pop();
         const tableSchema = parts.pop() ?? schema;
         if (!tableSchema) continue;
         target = { uid, schema: tableSchema, table };
      }

      const task = blockingTask(tasks, target, target.table === undefined ? 'drop-schema' : action);
      if (task) return { task, object: info.object };
   }
   return null;
}
