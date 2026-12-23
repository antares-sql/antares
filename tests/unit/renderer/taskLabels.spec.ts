import { describe, expect, it } from 'vitest';

import { TaskInfo } from '../../../src/common/interfaces/tasks';
import { formatTaskDuration, taskLabel } from '../../../src/renderer/libs/tasks';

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
   });

   it('durations', () => {
      expect(formatTaskDuration(0, 900)).toBe('0s');
      expect(formatTaskDuration(0, 61_000)).toBe('1m 1s');
      expect(formatTaskDuration(0, 3_725_000)).toBe('1h 2m 5s');
   });
});
