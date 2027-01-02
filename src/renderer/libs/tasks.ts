import { Customizations } from 'common/interfaces/customizations';
import { TaskInfo, TaskWarning } from 'common/interfaces/tasks';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** Name of a file from its path, with both separators (a path may come from another OS in tests) */
const baseName = (file = '') => file.split(/[\\/]/).pop() || file;

/** What a task works on: the schema, the table if it's only one, or the file */
const subject = (task: TaskInfo) => {
   if (task.tables?.length === 1) return task.schema ? `${task.schema}.${task.tables[0]}` : task.tables[0];
   return task.schema || baseName(task.file);
};

/** Short name of a task for lists, notifications and tooltips, e.g. "SQL export of shop" */
export function taskLabel (task: TaskInfo, t: Translate): string {
   switch (task.kind) {
      case 'export':
         return t('tasks.exportOf', { name: subject(task) });
      case 'import-sql':
         return t('tasks.importOf', { name: baseName(task.file) || task.schema });
      case 'parquet-export':
         return t('tasks.parquetExportOf', { name: baseName(task.file) || subject(task) });
      case 'export-rows':
         return t('tasks.rowsExportOf', { name: baseName(task.file) || subject(task) });
      case 'copy':
         return t('tasks.copyOf', { name: subject(task) });
      case 'import-file':
         return t('tasks.fileImportOf', { name: subject(task) });
   }
}

/** What a copy left out or didn't adapt */
export function warningText (warning: TaskWarning, t: Translate): string {
   switch (warning.code) {
      case 'foreignKeySkipped':
         return t('tasks.foreignKeySkipped', { table: warning.table, refTable: warning.refTable });
      case 'foreignKeyToMissing':
         return t('tasks.foreignKeyToMissing', { table: warning.table, refTable: warning.refTable });
      case 'schemaInCode':
         return t('tasks.schemaInCode', { name: warning.name, schema: warning.schema });
      case 'partitionDetached':
         return t('tasks.partitionDetached', { table: warning.table, partition: warning.partition });
      case 'partitionMissing':
         return t('tasks.partitionMissing', { table: warning.table, partition: warning.partition });
      case 'indexSkipped':
         return t('tasks.indexSkipped', { table: warning.table, index: warning.index, type: warning.type });
      case 'policyRoleMissing':
         return t('tasks.policyRoleMissing', { table: warning.table, policy: warning.policy, role: warning.role });
      case 'policiesUnknown':
         return t('tasks.policiesUnknown', { schema: warning.schema });
      case 'moduleSkipped':
         return t('tasks.moduleSkipped', { name: warning.name, type: warning.type });
      case 'objectSkipped':
         return t('tasks.objectSkipped', { name: warning.name, type: warning.type });
      case 'externalRows':
         return t('tasks.externalRows', { table: warning.table, file: warning.file });
   }
}

/**
 * Cancelling the task also undoes the changes of a tab not yet committed: an export that runs in the transaction of
 * the tab, on an engine where an interrupted query aborts it
 */
export function cancelUndoesChanges (task: TaskInfo, customizations: Pick<Customizations, 'cancelAbortsTransaction'>): boolean {
   return task.status === 'running' &&
      (task.kind === 'export-rows' || task.kind === 'parquet-export') &&
      !!task.tabTransaction &&
      !!customizations.cancelAbortsTransaction;
}

/** e.g. 1h 2m 5s */
export function formatTaskDuration (start: number, end: number): string {
   const seconds = Math.max(0, Math.floor((end - start) / 1000));
   const h = Math.floor(seconds / 3600);
   const m = Math.floor((seconds % 3600) / 60);
   const s = seconds % 60;
   return [h ? `${h}h` : '', h || m ? `${m}m` : '', `${s}s`].filter(Boolean).join(' ');
}

type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

/** How far the center of a minimized dialog moves to land on the center of the tasks icon */
export function minimizeOffset (dialog: Box, icon: Box) {
   return {
      x: icon.left + icon.width / 2 - (dialog.left + dialog.width / 2),
      y: icon.top + icon.height / 2 - (dialog.top + dialog.height / 2)
   };
}

/**
 * Before the minimize animation (`task-minimize` transition): aims it at the tasks icon of the side bar, wherever it
 * is (window size, zoom, right to left). Without the icon the CSS keeps its fallback toward the bottom left.
 */
export function aimAtTasksIcon (el: Element) {
   const dialog = el.querySelector('.modal-container');
   const icon = document.querySelector('.settingbar-tasks');
   if (!dialog || !icon) return;
   const { x, y } = minimizeOffset(dialog.getBoundingClientRect(), icon.getBoundingClientRect());
   (el as HTMLElement).style.setProperty('--minimize-x', `${x}px`);
   (el as HTMLElement).style.setProperty('--minimize-y', `${y}px`);
}
