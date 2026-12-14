import { computed, Ref, ref } from 'vue';

interface ModalItem {
   // eslint-disable-next-line camelcase
   _antares_id?: string;
}

/**
 * Unconfirmed changes of a table structure modal (indexes, foreign keys, checks) that edits a copy of a list.
 * - isChanged: the copy differs from the list received by the modal (changes not confirmed yet)
 * - isUnsaved: the copy differs from the saved table (also changes confirmed earlier and not saved yet):
 *   enables the Restore button, which goes back to the saved list
 * - isItemChanged: item new or modified since the last save, marked in the list with the same dot as a tab
 *   with unsaved changes
 * - requestHide: the modal hides (cancel, close button, Esc, click outside) only after asking to discard the
 *   unconfirmed changes
 *
 * @param original list received by the modal
 * @param proxy copy edited by the modal
 * @param hide closes the modal
 * @param saved list of the saved table (defaults to the received one)
 */
export function useUnconfirmedChanges<T extends ModalItem> (original: () => T[], proxy: Ref<T[]>, hide: () => void, saved: () => T[] = original) {
   const isChanged = computed(() => JSON.stringify(original()) !== JSON.stringify(proxy.value));
   const isUnsaved = computed(() => JSON.stringify(saved()) !== JSON.stringify(proxy.value));
   const isDiscardModal = ref(false);
   let isConfirmed = false;

   const isItemChanged = (item: T) => {
      const savedItem = saved().find(i => i._antares_id === item._antares_id);
      return !savedItem || JSON.stringify(savedItem) !== JSON.stringify(item);
   };

   /** To call on confirm: BaseConfirmModal emits hide right after confirm, which must not ask */
   const markConfirmed = () => {
      isConfirmed = true;
   };

   const requestHide = () => {
      if (isConfirmed || !isChanged.value)
         hide();
      else
         isDiscardModal.value = true;
   };

   return { isChanged, isUnsaved, isDiscardModal, isItemChanged, markConfirmed, requestHide };
}
