import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskInfo } from '../../../src/common/interfaces/tasks';
import { useTasksStore } from '../../../src/renderer/stores/tasks';

const ipc = vi.hoisted(() => ({
   update: null as null | ((task: unknown) => void),
   removed: null as null | ((id: string) => void),
   initial: [] as unknown[],
   cancel: vi.fn(async () => ({ status: 'success', response: { willAbort: true } })),
   clearFinished: vi.fn(async () => ({ status: 'success' }))
}));

vi.mock('@/ipc-api/Tasks', () => ({
   default: {
      list: async () => ({ status: 'success', response: ipc.initial }),
      cancel: ipc.cancel,
      clearFinished: ipc.clearFinished,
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
