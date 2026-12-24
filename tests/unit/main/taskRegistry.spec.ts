import { describe, expect, it, vi } from 'vitest';

import { TaskRegistry } from '../../../src/main/libs/tasks/TaskRegistry';

const exportTask = (uid = 'a') => ({ kind: 'export' as const, uid, schema: 's', busy: [] as never[] });

describe('TaskRegistry', () => {
   it('gives every task its own id', () => {
      const tasks = new TaskRegistry();
      const one = tasks.start(exportTask(), { cancel: () => null });
      const two = tasks.start(exportTask(), { cancel: () => null });
      expect(one.id).not.toBe(two.id);
      expect(tasks.list().map(t => t.id)).toEqual([one.id, two.id]);
   });

   it('keeps an id given by the renderer', () => {
      const tasks = new TaskRegistry();
      expect(tasks.start({ ...exportTask(), id: 'x1' }, { cancel: () => null }).id).toBe('x1');
   });

   it('notifies every change with the whole task', () => {
      const tasks = new TaskRegistry();
      const seen: string[] = [];
      tasks.onChange(task => seen.push(`${task.status}:${task.progress.percentage ?? '-'}`));
      const task = tasks.start(exportTask(), { cancel: () => null });
      tasks.progress(task.id, { percentage: 50 });
      tasks.finish(task.id, 'completed');
      expect(seen).toEqual(['running:-', 'running:50', 'completed:50']);
      expect(tasks.get(task.id).endedAt).toBeTypeOf('number');
   });

   it('collects errors while running', () => {
      const tasks = new TaskRegistry();
      const task = tasks.start(exportTask(), { cancel: () => null });
      tasks.addError(task.id, { time: 't', message: 'm' });
      expect(tasks.get(task.id).errors).toEqual([{ time: 't', message: 'm' }]);
   });

   it('cancels one task without touching another', () => {
      const tasks = new TaskRegistry();
      const cancelA = vi.fn();
      const cancelB = vi.fn();
      const a = tasks.start(exportTask('a'), { cancel: cancelA });
      tasks.start(exportTask('b'), { cancel: cancelB });
      expect(tasks.cancel(a.id)).toBe(true);
      expect(cancelA).toHaveBeenCalledOnce();
      expect(cancelB).not.toHaveBeenCalled();
   });

   it('does not cancel a finished task', () => {
      const tasks = new TaskRegistry();
      const cancel = vi.fn();
      const task = tasks.start(exportTask(), { cancel });
      tasks.finish(task.id, 'completed');
      expect(tasks.cancel(task.id)).toBe(false);
      expect(cancel).not.toHaveBeenCalled();
   });

   it('ignores changes after the end', () => {
      const tasks = new TaskRegistry();
      const task = tasks.start(exportTask(), { cancel: () => null });
      tasks.finish(task.id, 'cancelled');
      tasks.finish(task.id, 'error', 'late');
      tasks.progress(task.id, { percentage: 99 });
      expect(tasks.get(task.id)).toMatchObject({ status: 'cancelled', progress: {} });
   });

   it('finds the running import of a connection', () => {
      const tasks = new TaskRegistry();
      tasks.start(exportTask('a'), { cancel: () => null });
      expect(tasks.runningImport('a')).toBeUndefined();
      const imp = tasks.start({ kind: 'import-sql', uid: 'a', schema: 's', busy: [] }, { cancel: () => null });
      expect(tasks.runningImport('a')?.id).toBe(imp.id);
      expect(tasks.runningImport('b')).toBeUndefined();
      tasks.finish(imp.id, 'completed');
      expect(tasks.runningImport('a')).toBeUndefined();
   });

   it('clears finished tasks only', () => {
      const tasks = new TaskRegistry();
      const removed: string[] = [];
      tasks.onRemove(id => removed.push(id));
      const done = tasks.start(exportTask(), { cancel: () => null });
      const running = tasks.start(exportTask(), { cancel: () => null });
      tasks.finish(done.id, 'completed');
      tasks.clearFinished();
      expect(tasks.list().map(t => t.id)).toEqual([running.id]);
      expect(removed).toEqual([done.id]);
   });

   it('returns copies: callers can\'t change the registry', () => {
      const tasks = new TaskRegistry();
      const task = tasks.start(exportTask(), { cancel: () => null });
      task.status = 'error';
      tasks.list()[0].progress.percentage = 3;
      expect(tasks.get(task.id)).toMatchObject({ status: 'running', progress: {} });
   });
});
