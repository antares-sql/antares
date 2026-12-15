import { ChartConfig } from 'common/interfaces/charts';
import Store from 'electron-store';
import { defineStore } from 'pinia';

import { DEBUG_NOTE_PREFIX, getDebugNotes } from '@/libs/debugNotes';

export type TagCode = 'all' | 'note' | 'todo' | 'query'

export interface ConnectionNote {
   uid: string;
   cUid: string | null;
   title?: string;
   isArchived: boolean;
   type: TagCode;
   note: string;
   date: Date;
   /** Saved queries: chart of the result, given to the tab that opens the query */
   chart?: ChartConfig;
}

const persistentStore = new Store({ name: 'notes' });

// Migrate old scratchpad on new notes TODO: remove in future releases
const oldNotes = persistentStore.get('notes') as string;
if (oldNotes) {
   const newNotes = persistentStore.get('connectionNotes', []) as ConnectionNote[];
   newNotes.unshift({
      uid: 'N:LEGACY',
      cUid: null,
      isArchived: false,
      type: 'note',
      note: oldNotes,
      date: new Date()
   });

   persistentStore.delete('notes');

   persistentStore.set('connectionNotes', newNotes);
}

export const useScratchpadStore = defineStore('scratchpad', {
   state: () => ({
      selectedTag: 'all',
      /** Connection specific notes */
      connectionNotes: persistentStore.get('connectionNotes', []) as ConnectionNote[]
   }),
   actions: {
      changeNotes (notes: ConnectionNote[]) {
         this.connectionNotes = notes;
         persistentStore.set('connectionNotes', this.connectionNotes);
      },
      addNote (note: ConnectionNote) {
         this.connectionNotes = [
            note,
            ...this.connectionNotes
         ];
         persistentStore.set('connectionNotes', this.connectionNotes);
      },
      editNote (note: ConnectionNote) {
         this.connectionNotes = (this.connectionNotes as ConnectionNote[]).map(n => {
            if (n.uid === note.uid)
               n = note;

            return n;
         });
         persistentStore.set('connectionNotes', this.connectionNotes);
      },
      /** Notes of a deleted connection are user content: they are kept, for all connections */
      unlinkConnection (cUid: string) {
         if (!(this.connectionNotes as ConnectionNote[]).some(n => n.cUid === cUid)) return;
         this.connectionNotes = (this.connectionNotes as ConnectionNote[]).map(n => n.cUid === cUid ? { ...n, cUid: null } : n);
         persistentStore.set('connectionNotes', this.connectionNotes);
      },
      /** Debug only: adds (or replaces) the notes and saved queries of the debug connections */
      applyDebugNotes (notes: ConnectionNote[] = getDebugNotes()) {
         this.connectionNotes = [
            ...notes,
            ...(this.connectionNotes as ConnectionNote[]).filter(n => !n.uid.startsWith(DEBUG_NOTE_PREFIX))
         ];
         persistentStore.set('connectionNotes', this.connectionNotes);
      }
   }
});
