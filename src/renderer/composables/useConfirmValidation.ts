import { nextTick, Ref, ref } from 'vue';

/**
 * Checks the items of a table structure modal (indexes, foreign keys, checks) on confirm, instead of dropping the
 * incomplete ones silently. Problems are shown only after a confirm attempt, and update while the user fixes them.
 *
 * @param proxy items edited by the modal
 * @param problemsOf names of the missing values of an item (e.g. `['fields']`), empty if it is complete
 * @param message announced to screen readers when the confirm is refused
 */
export function useConfirmValidation<T> (proxy: Ref<T[]>, problemsOf: (item: T) => string[], message: () => string) {
   const isShowingProblems = ref(false);
   /** Text of a persistent role="alert" element: it changes on every refused confirm, so it is announced again */
   const alertText = ref('');

   const hasProblem = (item: T, name?: string) => {
      if (!isShowingProblems.value || !item) return false;
      const problems = problemsOf(item);
      return name ? problems.includes(name) : problems.length > 0;
   };

   /** The first incomplete item, or null if all can be confirmed: then the problems become visible */
   const firstIncomplete = (): T | null => {
      const item = proxy.value.find(item => problemsOf(item).length > 0);
      if (!item) return null;

      isShowingProblems.value = true;
      alertText.value = '';
      nextTick(() => {
         alertText.value = message();
      });
      return item;
   };

   /** Hides the problems until the next refused confirm (e.g. the changes are discarded or saved) */
   const hideProblems = () => {
      isShowingProblems.value = false;
      alertText.value = '';
   };

   return { hasProblem, firstIncomplete, hideProblems, alertText };
}
