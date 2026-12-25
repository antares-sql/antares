import { blockingTask, BusyAction, BusyTarget } from 'common/libs/busyElements';

import { TaskRegistry } from './TaskRegistry';

/**
 * IPC channels that would break a task using their element, and how to read the element from their parameters.
 * Checked in the main process too: covers dialogs opened before the task started and actions the UI let through.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const GUARDED_CHANNELS: Record<string, { action: BusyAction; target: (params: any) => BusyTarget }> = {
   'alter-table': { action: 'alter', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'truncate-table': { action: 'truncate', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'drop-table': { action: 'drop', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'update-table-cell': { action: 'edit-rows', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'update-table-rows': { action: 'edit-rows', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'delete-table-rows': { action: 'edit-rows', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'insert-table-fake-rows': { action: 'edit-rows', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'import-table-file': { action: 'edit-rows', target: p => ({ uid: p.uid, schema: p.schema, table: p.table }) },
   'update-schema': { action: 'alter-schema', target: p => ({ uid: p.uid, schema: p.name }) },
   'delete-schema': { action: 'drop-schema', target: p => ({ uid: p.uid, schema: p.database }) }
};

export class ElementInUseError extends Error {
   constructor (name: string, kind: string) {
      super(`"${name}" is in use by a running ${kind} task: wait for it to end or cancel it`);
      this.name = 'ElementInUseError';
   }
}

/** Throws ElementInUseError if a running task uses the element the channel would change */
export function assertNotBusy (tasks: TaskRegistry, channel: string, params: unknown) {
   const guard = GUARDED_CHANNELS[channel];
   if (!guard) return;
   const target = guard.target(params);
   const task = blockingTask(tasks.running(), target, guard.action);
   if (task) throw new ElementInUseError(target.table ?? target.schema, task.kind);
}

/** The error envelope of a refused call, null if it's allowed (handlers that build their envelope by hand) */
export function busyEnvelope (tasks: TaskRegistry, channel: string, params: unknown) {
   try {
      assertNotBusy(tasks, channel, params);
      return null;
   }
   catch (err) {
      return { status: 'error' as const, response: err.toString() };
   }
}
