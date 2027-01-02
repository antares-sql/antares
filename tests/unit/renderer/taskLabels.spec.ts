import { describe, expect, it } from 'vitest';

import { TaskInfo, TaskWarning } from '../../../src/common/interfaces/tasks';
import { enUS } from '../../../src/renderer/i18n/en-US';
import { cancelUndoesChanges, formatTaskDuration, minimizeOffset, taskLabel, warningText } from '../../../src/renderer/libs/tasks';

const t = (key: string, params?: Record<string, unknown>) => `${key}${params ? JSON.stringify(params) : ''}`;

const task = (patch: Partial<TaskInfo>): TaskInfo => ({
   id: 'x', kind: 'export', uid: 'c', status: 'running', progress: {}, errors: [], startedAt: 0, busy: [], ...patch
});

describe('task labels', () => {
   it('export of a whole schema, of one table, of a file', () => {
      expect(taskLabel(task({ schema: 'shop', tables: ['a', 'b'] }), t)).toBe('tasks.exportOf{"name":"shop"}');
      expect(taskLabel(task({ schema: 'shop', tables: ['a'] }), t)).toBe('tasks.exportOf{"name":"shop.a"}');
      expect(taskLabel(task({ kind: 'import-sql', schema: 'shop', file: '/tmp/dump.sql' }), t)).toBe('tasks.importOf{"name":"dump.sql"}');
      expect(taskLabel(task({ kind: 'import-sql', schema: 'shop', file: 'C:\\dumps\\dump.sql' }), t)).toBe('tasks.importOf{"name":"dump.sql"}');
      expect(taskLabel(task({ kind: 'parquet-export', file: '/x/out.parquet' }), t)).toBe('tasks.parquetExportOf{"name":"out.parquet"}');
      expect(taskLabel(task({ kind: 'import-file', schema: 's', tables: ['t'] }), t)).toBe('tasks.fileImportOf{"name":"s.t"}');
      expect(taskLabel(task({ kind: 'copy', schema: 'shop', tables: ['a', 'b'] }), t)).toBe('tasks.copyOf{"name":"shop"}');
   });

   it('what a copy left out: every warning has a text with its names', () => {
      const warnings: TaskWarning[] = [
         { code: 'foreignKeySkipped', table: 'a', refTable: 'b' },
         { code: 'foreignKeyToMissing', table: 'a', refTable: 'b' },
         { code: 'schemaInCode', name: 'a', schema: 'b' },
         { code: 'partitionDetached', table: 'a', partition: 'b' },
         { code: 'partitionMissing', table: 'a', partition: 'b' },
         { code: 'indexSkipped', table: 'a', index: 'b', type: 'c' },
         { code: 'policyRoleMissing', table: 'a', policy: 'b', role: 'c' },
         { code: 'policiesUnknown', schema: 'a' },
         { code: 'moduleSkipped', name: 'a', type: 'b' },
         { code: 'objectSkipped', name: 'a', type: 'b' },
         { code: 'externalRows', table: 'a', file: 'b' }
      ];
      for (const warning of warnings) {
         const { code, ...names } = warning;
         expect(warningText(warning, t)).toBe(`tasks.${code}${JSON.stringify(names)}`);
         const text = enUS.tasks[code];
         for (const name of Object.keys(names)) expect(text).toContain(`{${name}}`);
      }
   });

   it('durations', () => {
      expect(formatTaskDuration(0, 900)).toBe('0s');
      expect(formatTaskDuration(0, 61_000)).toBe('1m 1s');
      expect(formatTaskDuration(0, 3_725_000)).toBe('1h 2m 5s');
   });
});

describe('minimizeOffset', () => {
   it('moves the center of the dialog onto the center of the tasks icon', () => {
      const dialog = { left: 300, top: 100, width: 600, height: 400 };
      const icon = { left: 10, top: 600, width: 40, height: 40 };
      expect(minimizeOffset(dialog, icon)).toEqual({ x: -570, y: 320 });
   });
});

describe('cancelUndoesChanges', () => {
   const aborts = { cancelAbortsTransaction: true };
   const survives = { cancelAbortsTransaction: false };

   it('only for an export in the open transaction of a tab, where a cancel aborts it', () => {
      expect(cancelUndoesChanges(task({ kind: 'export-rows', tabTransaction: true }), aborts)).toBe(true);
      expect(cancelUndoesChanges(task({ kind: 'parquet-export', tabTransaction: true }), aborts)).toBe(true);
   });

   it('the transaction survives the cancel (MySQL, SQL Server, SQLite, Firebird): nothing is lost', () => {
      expect(cancelUndoesChanges(task({ kind: 'export-rows', tabTransaction: true }), survives)).toBe(false);
      expect(cancelUndoesChanges(task({ kind: 'export-rows', tabTransaction: true }), {})).toBe(false);
   });

   it('autocommit, or a task outside a tab: nothing to lose', () => {
      expect(cancelUndoesChanges(task({ kind: 'export-rows' }), aborts)).toBe(false);
      expect(cancelUndoesChanges(task({ kind: 'import-file', tabTransaction: true }), aborts)).toBe(false);
      expect(cancelUndoesChanges(task({ kind: 'export-rows', tabTransaction: true, status: 'completed' }), aborts)).toBe(false);
   });
});
