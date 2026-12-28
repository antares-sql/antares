import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, reactive } from 'vue';

import { useConnectionOpener } from '../../../src/renderer/composables/useConnectionOpener';

const status: Record<string, string> = reactive({});
const workspaces = reactive({
   getSelected: 'own',
   getWorkspace: (uid: string) => ({ connectionStatus: status[uid] ?? 'disconnected' }),
   connectWorkspace: vi.fn(),
   removeConnected: vi.fn(),
   loadSavedExtensions: vi.fn()
});
const ipc = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn(), abortConnection: vi.fn() }));
const saved: Record<string, { uid: string; ask?: boolean }> = { own: { uid: 'own' }, a: { uid: 'a' }, b: { uid: 'b' }, asks: { uid: 'asks', ask: true } };
const tasks = { running: [] as { busy: { uid: string }[] }[] };

vi.mock('@/ipc-api/Connection', () => ({ default: ipc }));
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
      // Not the last one the user worked on
      expect(workspaces.connectWorkspace.mock.calls[0][1]).toMatchObject({ isAutomatic: true });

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

describe('useConnectionOpener, hidden', () => {
   const structure = [{ name: 'shop', tables: [] as unknown[] }];
   const setup = () => effectScope().run(() => useConnectionOpener({ isHidden: true }));

   beforeEach(() => {
      for (const uid of Object.keys(status)) delete status[uid];
      status.own = 'connected';
      workspaces.getSelected = 'own';
      workspaces.removeConnected.mockReset();
      workspaces.connectWorkspace.mockReset().mockImplementation(async ({ uid }) => {
         status[uid] = 'connected';
      });
      ipc.connect.mockReset().mockResolvedValue({ status: 'success', response: structure });
      ipc.disconnect.mockReset();
      ipc.abortConnection.mockReset();
   });

   it('opens a connection of its own, that the workspace knows nothing of', async () => {
      const { open, closeOpened, isOpen, sessionUid, structureOf } = setup();
      expect(await open('a')).toBe(true);

      const used = sessionUid('a');
      expect(used).toBeTruthy();
      expect(used).not.toBe('a');
      expect(ipc.connect.mock.calls[0][0]).toMatchObject({ uid: used });
      expect(workspaces.connectWorkspace).not.toHaveBeenCalled();
      expect(isOpen('a')).toBe(true);
      expect(structureOf('a')).toEqual(structure);

      expect(await open('a')).toBe(true);
      expect(ipc.connect).toHaveBeenCalledTimes(1);

      closeOpened(['a']);
      expect(ipc.disconnect).not.toHaveBeenCalled();
      closeOpened();
      expect(ipc.disconnect.mock.calls).toEqual([[used]]);
      expect(isOpen('a')).toBe(false);
      expect(workspaces.removeConnected).not.toHaveBeenCalled();
   });

   it('uses the workspace of the connections that are open', async () => {
      const { open, sessionUid } = setup();
      expect(await open('own')).toBe(true);
      expect(ipc.connect).not.toHaveBeenCalled();
      expect(sessionUid('own')).toBe('own');
   });

   it('opens the workspace when asked, with the credentials already given', async () => {
      const { open, openWorkspace, connectWith, askingUid, sessionUid } = setup();
      const opening = open('asks');
      connectWith({ user: 'u', password: 'p' });
      await opening;
      const used = sessionUid('asks');

      expect(await openWorkspace('asks')).toBe(true);
      expect(askingUid.value).toBe('');
      expect(workspaces.connectWorkspace.mock.calls[0][0]).toMatchObject({ uid: 'asks', user: 'u', password: 'p' });
      // The user asked for it
      expect(workspaces.connectWorkspace.mock.calls[0][1].isAutomatic).toBeFalsy();
      expect(ipc.disconnect.mock.calls).toEqual([[used]]);
      expect(sessionUid('asks')).toBe('asks');
   });

   it('tells why a connection did not open', async () => {
      const { open, error, isOpen } = setup();
      ipc.connect.mockResolvedValueOnce({ status: 'error', response: 'refused' });
      expect(await open('a')).toBe(false);
      expect(error.value).toEqual({ uid: 'a', message: 'refused' });
      expect(isOpen('a')).toBe(false);
   });

   it('leaves nothing open when stopped while connecting', async () => {
      const { open, abort, error, isOpen } = setup();
      let answer: (value: unknown) => void;
      ipc.connect.mockReturnValueOnce(new Promise(resolve => {
         answer = resolve;
      }));
      const opening = open('a');
      abort();
      const { uid } = ipc.connect.mock.calls[0][0];
      expect(ipc.abortConnection).toHaveBeenCalledWith(uid);
      answer({ status: 'success', response: structure });
      expect(await opening).toBe(false);
      expect(ipc.disconnect).toHaveBeenCalledWith(uid);
      expect(error.value).toBeNull();
      expect(isOpen('a')).toBe(false);
   });
});
