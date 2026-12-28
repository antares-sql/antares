import { ref, watch } from 'vue';

import { useConnectionsStore } from '@/stores/connections';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

interface Credentials {
   user: string;
   password: string;
}

/**
 * Opens other saved connections for something that needs them too, as from the left bar, and closes them again when it's
 * done. The ones that were already open, or that the user went to in the meantime, are left as they are.
 */
export function useConnectionOpener () {
   const connectionsStore = useConnectionsStore();
   const workspacesStore = useWorkspacesStore();
   const tasksStore = useTasksStore();

   const connectingUid = ref('');
   /** Its credentials are not saved: show `ModalAskCredentials` */
   const askingUid = ref('');
   const error = ref<{ uid: string; message: string } | null>(null);
   const opened = new Set<string>();
   let controller: AbortController = null;
   let answer: (credentials: Credentials | null) => void = null;

   const isConnected = (uid: string) => workspacesStore.getWorkspace(uid)?.connectionStatus === 'connected';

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

   /** Whether it's open at the end. One at a time */
   const open = async (uid: string): Promise<boolean> => {
      if (isConnected(uid)) return true;
      const connection = connectionsStore.getConnectionByUid(uid);
      if (!connection || connectingUid.value || askingUid.value) return false;

      error.value = null;
      const credentials = connection.ask ? await askCredentials(uid) : {};
      if (!credentials) return false;

      const { signal } = controller = new AbortController();
      connectingUid.value = uid;
      try {
         await workspacesStore.connectWorkspace({ ...connection, ...credentials }, { signal });
         if (isConnected(uid) && workspacesStore.getSelected !== uid) opened.add(uid);
      }
      catch (err) {
         if (!signal.aborted) error.value = { uid, message: String(err.message ?? err) };
      }
      connectingUid.value = '';
      return isConnected(uid);
   };

   /** Closes what was opened here, but what is in `keep` or used by a task */
   const closeOpened = (keep: string[] = []) => {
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
      open,
      closeOpened,
      abort: () => controller?.abort(),
      connectWith: (credentials: Credentials) => {
         reply(credentials);
      },
      /** Whether it was asking */
      cancelAsking: () => reply(null)
   };
}
