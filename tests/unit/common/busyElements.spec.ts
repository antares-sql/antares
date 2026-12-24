import { describe, expect, it } from 'vitest';

import { TaskInfo } from '../../../src/common/interfaces/tasks';
import { blockingTask, busyStatement } from '../../../src/common/libs/busyElements';
import { summarizeStatements } from '../../../src/common/libs/sqlStatementSummary';

const task = (patch: Partial<TaskInfo>): TaskInfo => ({
   id: 't', kind: 'export', uid: 'c', status: 'running', progress: {}, errors: [], startedAt: 0, busy: [], ...patch
});

const importTable = task({ id: 'it', kind: 'import-file', busy: [{ uid: 'c', schema: 's', table: 'orders', use: 'import-table' }] });
const importSchema = task({ id: 'is', kind: 'import-sql', busy: [{ uid: 'c', schema: 's', use: 'import-schema' }] });
const exporting = task({ id: 'ex', kind: 'export', busy: [{ uid: 'c', schema: 's', table: 'orders', use: 'export' }] });

const orders = { uid: 'c', schema: 's', table: 'orders' };
const other = { uid: 'c', schema: 's', table: 'customers' };

describe('blockingTask', () => {
   it('import into a table: its structure and rows, nothing else', () => {
      for (const action of ['alter', 'rename', 'truncate', 'drop', 'edit-rows'] as const)
         expect(blockingTask([importTable], orders, action)?.id).toBe('it');
      expect(blockingTask([importTable], other, 'drop')).toBeNull();
      expect(blockingTask([importTable], { uid: 'c', schema: 's' }, 'alter-schema')).toBeNull();
   });

   it('import of a SQL dump: the schema and every table of it', () => {
      expect(blockingTask([importSchema], other, 'edit-rows')?.id).toBe('is');
      expect(blockingTask([importSchema], orders, 'alter')?.id).toBe('is');
      expect(blockingTask([importSchema], { uid: 'c', schema: 's' }, 'drop-schema')?.id).toBe('is');
      expect(blockingTask([importSchema], { uid: 'c', schema: 's' }, 'alter-schema')?.id).toBe('is');
      expect(blockingTask([importSchema], { uid: 'c', schema: 'other', table: 'x' }, 'drop')).toBeNull();
   });

   it('export: structure of the exported tables and the schema, never the rows', () => {
      for (const action of ['alter', 'rename', 'truncate', 'drop'] as const)
         expect(blockingTask([exporting], orders, action)?.id).toBe('ex');
      expect(blockingTask([exporting], orders, 'edit-rows')).toBeNull();
      expect(blockingTask([exporting], other, 'drop')).toBeNull();
      expect(blockingTask([exporting], { uid: 'c', schema: 's' }, 'drop-schema')?.id).toBe('ex');
      expect(blockingTask([exporting], { uid: 'c', schema: 's' }, 'alter-schema')).toBeNull();
   });

   it('only running tasks of the same connection count', () => {
      expect(blockingTask([{ ...importSchema, status: 'completed' }], orders, 'drop')).toBeNull();
      expect(blockingTask([importSchema], { uid: 'other', schema: 's', table: 'orders' }, 'drop')).toBeNull();
   });

   it('reading is always allowed', () => {
      expect(blockingTask([importTable, importSchema, exporting], orders, 'read')).toBeNull();
   });

   it('compares names as written: a case-insensitive engine is matched by its own catalog names', () => {
      expect(blockingTask([exporting], { uid: 'c', schema: 's', table: 'ORDERS' }, 'drop')).toBeNull();
   });
});

describe('busyStatement', () => {
   const busy = (sql: string, schema = 's') => busyStatement(summarizeStatements(sql, 'pg'), [exporting, importTable], 'c', schema);

   it('finds a structure change of a table in use', () => {
      expect(busy('DROP TABLE orders')).toMatchObject({ object: 'orders', task: { id: 'ex' } });
      expect(busy('ALTER TABLE s.orders ADD COLUMN x int')).toMatchObject({ object: 's.orders' });
      expect(busy('TRUNCATE orders')).toMatchObject({ object: 'orders' });
      expect(busy('SELECT 1; DROP SCHEMA s CASCADE')).toMatchObject({ object: 's' });
   });

   it('ignores other tables, other schemas and changes of rows', () => {
      expect(busy('DROP TABLE customers')).toBeNull();
      expect(busy('DROP TABLE orders', 'other')).toBeNull();
      expect(busy('DROP TABLE other.orders')).toBeNull();
      expect(busy('DELETE FROM orders WHERE id = 1')).toBeNull();
      expect(busy('SELECT * FROM orders')).toBeNull();
   });

   it('rows of a table being imported into', () => {
      expect(busyStatement(summarizeStatements('DELETE FROM orders', 'pg'), [importTable], 'c', 's')).toBeNull();
   });
});
