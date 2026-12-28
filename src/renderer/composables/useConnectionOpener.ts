import { ConnectionParams } from 'common/interfaces/antares';
import { uidGen } from 'common/libs/uidGen';
import { reactive, ref, watch } from 'vue';

import Connection from '@/ipc-api/Connection';
import { useConnectionsStore } from '@/stores/connections';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore, WorkspaceStructure } from '@/stores/workspaces';

interface Credentials {
   user: string;
   password: string;
}

/** A connection the workspace knows nothing of */
interface HiddenSession {
   /** Its uid in main */
   uid: string;
   structure: WorkspaceStructure[];
   /** The ones that were asked: the workspace, if it's opened, doesn't ask them again */
   credentials: Partial<Credentials>;
}

/**
 * Opens other saved connections for something that needs them too, and closes them again when it's done. The ones that
 * were already open, or that the user went to in the meantime, are left as they are.
 *
 * They open as from the left bar or, with `isHidden`, as connections of their own that the window doesn't show: use them
 * with `sessionUid()`, and `openWorkspace()` when the user has to go there.
 */
export function useConnectionOpener ({ isHidden = false }: { isHidden?: boolean } = {}) {
   const connectionsStore = useConnectionsStore();
   const workspacesStore = useWorkspacesStore();
   const tasksStore = useTasksStore();

   const connectingUid = ref('');
   /** Its credentials are not saved: show `ModalAskCredentials` */
   const askingUid = ref('');
   const error = ref<{ uid: string; message: string } | null>(null);
   const opened = new Set<string>();
   const sessions = reactive(new Map<string, HiddenSession>());
   let controller: AbortController = null;
   let answer: (credentials: Credentials | null) => void = null;

   const isConnected = (uid: string) => workspacesStore.getWorkspace(uid)?.connectionStatus === 'connected';
   const isOpen = (uid: string) => isConnected(uid) || sessions.has(uid);

   /** What to call main with */
   const sessionUid = (uid: string) => isConnected(uid) ? uid : sessions.get(uid)?.uid;
   const structureOf = (uid: string): WorkspaceStructure[] => (isConnected(uid) ? workspacesStore.getWorkspace(uid) : sessions.get(uid))?.structure ?? [];

   const closeSession = (uid: string) => {
      const session = sessions.get(uid);
      if (!session) return;
      sessions.delete(uid);
      Connection.disconnect(session.uid);
   };

   const connectHidden = async (connection: ConnectionParams, credentials: Partial<Credentials>, signal: AbortSignal) => {
      const uid = uidGen('H');
      signal.addEventListener('abort', () => Connection.abortConnection(uid), { once: true });
      const { status, response } = await Connection.connect({ ...connection, ...credentials, uid });
      if (status === 'abort') return;
      if (status === 'error') throw new Error(String(response));
      if (!signal.aborted) await workspacesStore.loadSavedExtensions(connection.uid, uid);
      if (signal.aborted) Connection.disconnect(uid);
      else sessions.set(connection.uid, { uid, structure: response, credentials });
   };

   const askCredentials = (uid: string) => {
      askingUid.value = uid;
      return new Promise<Credentials | null>(resolve => {
         answer = resolve;
      });
   };

   const reply = (credentials: Credentials | null) => {
      const wasAsking = !!askingUid.value;
      askingUid.value = '';
      answer?.(credentials);
      answer = null;
      return wasAsking;
   };

   const connect = async (uid: string, inWorkspace: boolean): Promise<boolean> => {
      const isDone = inWorkspace ? isConnected : isOpen;
      if (isDone(uid)) return true;
      const connection = connectionsStore.getConnectionByUid(uid);
      if (!connection || connectingUid.value || askingUid.value) return false;

      error.value = null;
      const credentials = sessions.get(uid)?.credentials ?? (connection.ask ? await askCredentials(uid) : {});
      if (!credentials) return false;

      const { signal } = controller = new AbortController();
      connectingUid.value = uid;
      try {
         if (!inWorkspace) await connectHidden(connection, credentials, signal);
         else {
            await workspacesStore.connectWorkspace({ ...connection, ...credentials }, { signal, isAutomatic: !isHidden });
            if (!isHidden && isConnected(uid) && workspacesStore.getSelected !== uid) opened.add(uid);
         }
      }
      catch (err) {
         if (!signal.aborted) error.value = { uid, message: String(err.message ?? err) };
      }
      connectingUid.value = '';
      return isDone(uid);
   };

   /** Whether it's open at the end. One at a time */
   const open = (uid: string) => connect(uid, !isHidden);

   /** Opens it as the user does from the left bar, in place of the hidden one */
   const openWorkspace = async (uid: string): Promise<boolean> => {
      const isDone = await connect(uid, true);
      if (isDone) closeSession(uid);
      return isDone;
   };

   /** Closes what was opened here, but what is in `keep` or used by a task */
   const closeOpened = (keep: string[] = []) => {
      for (const uid of [...sessions.keys()])
         if (!keep.includes(uid)) closeSession(uid);
      for (const uid of opened) {
         if (keep.includes(uid)) continue;
         opened.delete(uid);
         const isBusy = tasksStore.running.some(({ busy }) => busy.some(element => element.uid === uid));
         if (isConnected(uid) && !isBusy) workspacesStore.removeConnected(uid);
      }
   };

   watch(() => workspacesStore.getSelected, uid => opened.delete(uid), { flush: 'sync' });

   return {
      connectingUid,
      askingUid,
      error,
      isOpen,
      sessionUid,
      structureOf,
      open,
      openWorkspace,
      closeOpened,
      abort: () => controller?.abort(),
      connectWith: (credentials: Credentials) => {
         reply(credentials);
      },
      /** Whether it was asking */
      cancelAsking: () => reply(null)
   };
}
