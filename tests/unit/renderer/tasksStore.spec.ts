import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskInfo } from '../../../src/common/interfaces/tasks';
import { onTaskEnded, useTasksStore } from '../../../src/renderer/stores/tasks';

const ipc = vi.hoisted(() => ({
   update: null as null | ((task: unknown) => void),
   removed: null as null | ((id: string) => void),
   initial: [] as unknown[],
   cancel: vi.fn(async () => ({ status: 'success', response: { willAbort: true } })),
   clearFinished: vi.fn(async () => ({ status: 'success' })),
   closeAnyway: vi.fn()
}));

vi.mock('@/ipc-api/Tasks', () => ({
   default: {
      list: async () => ({ status: 'success', response: ipc.initial }),
      cancel: ipc.cancel,
      clearFinished: ipc.clearFinished,
      closeAnyway: ipc.closeAnyway,
      onUpdate: (listener: (task: unknown) => void) => {
         ipc.update = listener;
         return (): void => undefined;
      },
      onRemoved: (listener: (id: string) => void) => {
         ipc.removed = listener;
         return (): void => undefined;
      }
   }
}));

const task = (id: string, patch: Partial<TaskInfo> = {}): TaskInfo => ({
   id,
   kind: 'export',
   uid: 'c1',
   schema: 's',
   status: 'running',
   progress: {},
   errors: [],
   startedAt: 1,
   busy: [],
   ...patch
});

describe('tasks store', () => {
   beforeEach(() => {
      setActivePinia(createPinia());
      ipc.initial = [];
   });

   it('starts from the tasks of the main process', async () => {
      ipc.initial = [task('a')];
      const store = useTasksStore();
      await store.init();
      expect(store.tasks.map(t => t.id)).toEqual(['a']);
   });

   it('disconnecting the destination of a copy asks first too, and stops it', async () => {
      const store = useTasksStore();
      store.tasks = [task('copy', { kind: 'copy', uid: 'c1', targetUid: 'c2' })];
      const disconnect = vi.fn();
      store.confirmDisconnect('c2', disconnect);
      expect(disconnect).not.toHaveBeenCalled();
      expect(store.tasksToStop.map(t => t.id)).toEqual(['copy']);
      await store.stopTasksAndGo();
      expect(ipc.cancel).toHaveBeenCalledWith({ id: 'copy', confirm: false });
      expect(disconnect).toHaveBeenCalled();
      store.confirmDisconnect('c3', disconnect);
      expect(disconnect).toHaveBeenCalledTimes(2);
   });

   it('mirrors updates and removals', async () => {
      const store = useTasksStore();
      await store.init();
      ipc.update(task('a'));
      ipc.update(task('b'));
      ipc.update(task('a', { progress: { percentage: 40 } }));
      expect(store.tasks.map(t => [t.id, t.progress.percentage])).toEqual([['a', 40], ['b', undefined]]);
      ipc.removed('a');
      expect(store.tasks.map(t => t.id)).toEqual(['b']);
   });

   it('an update newer than the initial list wins', async () => {
      ipc.initial = [task('a')];
      const store = useTasksStore();
      const loading = store.init();
      ipc.update(task('a', { status: 'completed' }));
      await loading;
      expect(store.getTask('a').status).toBe('completed');
   });

   it('splits running and finished tasks', async () => {
      const store = useTasksStore();
      await store.init();
      ipc.update(task('a', { status: 'completed' }));
      ipc.update(task('b'));
      expect(store.running.map(t => t.id)).toEqual(['b']);
      expect(store.finished.map(t => t.id)).toEqual(['a']);
   });

   it('overall progress averages the known percentages', async () => {
      const store = useTasksStore();
      await store.init();
      expect(store.overallProgress).toBeNull();
      ipc.update(task('a', { progress: { percentage: 20 } }));
      ipc.update(task('b', { progress: { percentage: 60 } }));
      ipc.update(task('c', { progress: { rows: 10 } }));
      expect(store.overallProgress).toBe(40);
   });

   it('cancels and clears through the main process', async () => {
      const store = useTasksStore();
      await store.init();
      await expect(store.cancel('a', true)).resolves.toBe(true);
      expect(ipc.cancel).toHaveBeenCalledWith({ id: 'a', confirm: true });
      await store.clearFinished();
      expect(ipc.clearFinished).toHaveBeenCalled();
   });

   it('init listens once', async () => {
      const store = useTasksStore();
      await store.init();
      const first = ipc.update;
      await store.init();
      expect(ipc.update).toBe(first);
   });
});

describe('task dialogs', () => {
   beforeEach(() => {
      setActivePinia(createPinia());
   });

   it('opens several dialogs, each with its own key', () => {
      const store = useTasksStore();
      const a = store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      const b = store.openDialog({ type: 'import-sql', uid: 'c2', schema: 'p', file: 'dump.sql' });
      expect(a).not.toBe(b);
      expect(store.dialogs.map(d => [d.type, d.uid, d.minimized])).toEqual([['export', 'c1', false], ['import-sql', 'c2', false]]);
   });

   it('minimizes and restores a dialog by its task', () => {
      const store = useTasksStore();
      const key = store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      store.setDialogTask(key, 'T1');
      store.minimizeDialog(key);
      expect(store.isMinimized(key)).toBe(true);
      expect(store.dialogOfTask('T1')?.key).toBe(key);
      expect(store.restoreTaskDialog('T1')).toBe(true);
      expect(store.isMinimized(key)).toBe(false);
   });

   it('restoring a task without a dialog says so', () => {
      const store = useTasksStore();
      expect(store.restoreTaskDialog('nope')).toBe(false);
   });

   it('closes a dialog', () => {
      const store = useTasksStore();
      const key = store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      store.closeDialog(key);
      expect(store.dialogs).toEqual([]);
   });

   it('a minimized dialog is not the visible one', () => {
      const store = useTasksStore();
      const a = store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      store.minimizeDialog(a);
      expect(store.hasVisibleDialog).toBe(false);
      store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      expect(store.hasVisibleDialog).toBe(true);
   });
});

describe('task end', () => {
   it('tells the listeners once when a task stops running', async () => {
      setActivePinia(createPinia());
      const store = useTasksStore();
      await store.init();
      const ended: string[] = [];
      const stop = onTaskEnded(t => ended.push(`${t.id}:${t.status}`));
      ipc.update(task('a'));
      ipc.update(task('a', { status: 'completed' }));
      ipc.update(task('a', { status: 'completed' }));
      ipc.update(task('b', { status: 'error' })); // never seen running: nothing ended here
      stop();
      expect(ended).toEqual(['a:completed']);
   });
});

describe('clear list', () => {
   it('also closes the minimized dialogs of the ended tasks', async () => {
      setActivePinia(createPinia());
      const store = useTasksStore();
      await store.init();
      ipc.update(task('done', { status: 'completed' }));
      ipc.update(task('busy'));
      const ended = store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      store.setDialogTask(ended, 'done');
      store.minimizeDialog(ended);
      const running = store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      store.setDialogTask(running, 'busy');
      store.minimizeDialog(running);
      const open = store.openDialog({ type: 'export', uid: 'c1', schema: 's' });
      await store.clearFinished();
      expect(store.dialogs.map(d => d.key)).toEqual([running, open]);
   });
});

describe('stopping the running tasks first', () => {
   beforeEach(() => {
      setActivePinia(createPinia());
      ipc.initial = [];
      ipc.cancel.mockClear();
      ipc.closeAnyway.mockClear();
   });

   it('disconnects at once when the connection has no running task', async () => {
      const store = useTasksStore();
      await store.init();
      ipc.update(task('a', { uid: 'other' }));
      ipc.update(task('b', { status: 'completed' }));
      const disconnect = vi.fn();
      store.confirmDisconnect('c1', disconnect);
      expect(disconnect).toHaveBeenCalledOnce();
      expect(store.stopConfirm).toBeNull();
   });

   it('asks before disconnecting a connection used by a running task', async () => {
      const store = useTasksStore();
      await store.init();
      ipc.update(task('a'));
      ipc.update(task('b', { uid: 'other' }));
      const disconnect = vi.fn();
      store.confirmDisconnect('c1', disconnect);
      expect(disconnect).not.toHaveBeenCalled();
      expect(store.stopConfirm).toEqual({ uid: 'c1' });
      expect(store.tasksToStop.map(t => t.id)).toEqual(['a']);

      await store.stopTasksAndGo();
      expect(ipc.cancel).toHaveBeenCalledWith({ id: 'a', confirm: false });
      expect(ipc.cancel).toHaveBeenCalledTimes(1);
      expect(disconnect).toHaveBeenCalledOnce();
      expect(store.stopConfirm).toBeNull();
   });

   it('does nothing when the user goes back', async () => {
      const store = useTasksStore();
      await store.init();
      ipc.update(task('a'));
      const disconnect = vi.fn();
      store.confirmDisconnect('c1', disconnect);
      store.dismissStopConfirm();
      expect(store.stopConfirm).toBeNull();
      expect(disconnect).not.toHaveBeenCalled();
      expect(ipc.cancel).not.toHaveBeenCalled();
   });

   it('lists every running task before closing the app, then lets main stop them and close', async () => {
      const store = useTasksStore();
      await store.init();
      ipc.update(task('a'));
      ipc.update(task('b', { uid: 'other' }));
      store.confirmClose();
      expect(store.stopConfirm).toEqual({ uid: null });
      expect(store.tasksToStop.map(t => t.id)).toEqual(['a', 'b']);

      await store.stopTasksAndGo();
      expect(ipc.closeAnyway).toHaveBeenCalledOnce();
      expect(ipc.cancel).not.toHaveBeenCalled();
   });
});

describe('a file to import chosen outside of the table tab', () => {
   beforeEach(() => {
      setActivePinia(createPinia());
   });

   it('is taken once, by the tab of that table', () => {
      const store = useTasksStore();
      store.requestFileImport({ uid: 'c1', schema: 's', table: 't', file: 'a.csv' });
      expect(store.takeFileImport('c1', 's', 'other')).toBeNull();
      expect(store.takeFileImport('c1', 's', 't')).toBe('a.csv');
      expect(store.takeFileImport('c1', 's', 't')).toBeNull();
   });
});
