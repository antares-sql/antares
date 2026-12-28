import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, reactive } from 'vue';

import { useConnectionOpener } from '../../../src/renderer/composables/useConnectionOpener';

const status: Record<string, string> = reactive({});
const workspaces = reactive({
   getSelected: 'own',
   getWorkspace: (uid: string) => ({ connectionStatus: status[uid] ?? 'disconnected' }),
   connectWorkspace: vi.fn(),
   removeConnected: vi.fn()
});
const saved: Record<string, { uid: string; ask?: boolean }> = { own: { uid: 'own' }, a: { uid: 'a' }, b: { uid: 'b' }, asks: { uid: 'asks', ask: true } };
const tasks = { running: [] as { busy: { uid: string }[] }[] };

vi.mock('@/stores/workspaces', () => ({ useWorkspacesStore: () => workspaces }));
vi.mock('@/stores/connections', () => ({ useConnectionsStore: () => ({ getConnectionByUid: (uid: string) => saved[uid] }) }));
vi.mock('@/stores/tasks', () => ({ useTasksStore: () => tasks }));

describe('useConnectionOpener', () => {
   const setup = () => effectScope().run(() => useConnectionOpener());

   beforeEach(() => {
      for (const uid of Object.keys(status)) delete status[uid];
      status.own = 'connected';
      workspaces.getSelected = 'own';
      tasks.running = [];
      workspaces.removeConnected.mockReset();
      workspaces.connectWorkspace.mockReset().mockImplementation(async ({ uid }) => {
         status[uid] = 'connected';
      });
   });

   it('opens what is closed, and closes only that', async () => {
      const { open, closeOpened, connectingUid } = setup();
      expect(await open('own')).toBe(true);
      expect(workspaces.connectWorkspace).not.toHaveBeenCalled();

      const opening = open('a');
      expect(connectingUid.value).toBe('a');
      expect(await opening).toBe(true);
      expect(connectingUid.value).toBe('');

      closeOpened();
      expect(workspaces.removeConnected.mock.calls).toEqual([['a']]);
      closeOpened();
      expect(workspaces.removeConnected).toHaveBeenCalledTimes(1);
   });

   it('keeps open the ones still needed, used by a task or visited by the user', async () => {
      const { open, closeOpened } = setup();
      for (const uid of ['a', 'b', 'asks']) {
         saved[uid] = { uid };
         await open(uid);
      }
      saved.asks = { uid: 'asks', ask: true };
      tasks.running = [{ busy: [{ uid: 'b' }] }];
      workspaces.getSelected = 'asks';
      await nextTick();
      workspaces.getSelected = 'own';
      await nextTick();
      closeOpened(['a']);
      expect(workspaces.removeConnected).not.toHaveBeenCalled();
      closeOpened();
      expect(workspaces.removeConnected.mock.calls).toEqual([['a']]);
   });

   it('asks for the credentials that are not saved', async () => {
      const { open, askingUid, connectWith, cancelAsking } = setup();
      const cancelled = open('asks');
      expect(askingUid.value).toBe('asks');
      expect(cancelAsking()).toBe(true);
      expect(await cancelled).toBe(false);
      expect(cancelAsking()).toBe(false);
      expect(workspaces.connectWorkspace).not.toHaveBeenCalled();

      const opening = open('asks');
      connectWith({ user: 'u', password: 'p' });
      expect(await opening).toBe(true);
      expect(workspaces.connectWorkspace.mock.calls[0][0]).toMatchObject({ uid: 'asks', user: 'u', password: 'p' });
      expect(askingUid.value).toBe('');
   });

   it('tells why a connection did not open, until the next attempt', async () => {
      const { open, error } = setup();
      workspaces.connectWorkspace.mockRejectedValueOnce(new Error('refused'));
      expect(await open('a')).toBe(false);
      expect(error.value).toEqual({ uid: 'a', message: 'refused' });
      expect(await open('a')).toBe(true);
      expect(error.value).toBeNull();
   });

   it('doesn\'t open a deleted connection', async () => {
      expect(await setup().open('gone')).toBe(false);
   });

   it('stops the connection in progress', async () => {
      const { open, abort, error } = setup();
      workspaces.connectWorkspace.mockImplementationOnce((_, { signal }) => new Promise((_resolve, reject) => {
         signal.addEventListener('abort', () => reject(new Error('aborted')));
      }));
      const opening = open('a');
      abort();
      expect(await opening).toBe(false);
      expect(error.value).toBeNull();
   });
});
