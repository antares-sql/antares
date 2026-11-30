import { nextTick, onBeforeUnmount, Ref, ref, useId } from 'vue';

import { isKeyboardModality } from '@/libs/a11y/inputModality';

/**
 * Non-modal popover opened by a toolbar toggle (`aria-controls` = `id`).
 * It closes on a pointer down outside it and its toggle; when it held the focus, the focus goes back
 * to the toggle (keyboard users only). The toggle can be rendered twice (toolbar + overflow menu): the visible one is used.
 */
export const useAnchoredPopover = (prefix: string) => {
   const id = `${prefix}-${useId()}`;
   const isOpen = ref(false);
   /** Template ref of the popover (element or component) */
   const popover: Ref<HTMLElement | { $el: HTMLElement }> = ref(null);

   const popoverEl = () => popover.value instanceof HTMLElement ? popover.value : popover.value?.$el;

   const toggleEl = () => [...document.querySelectorAll<HTMLElement>(`[aria-controls="${id}"]`)]
      .find(el => el.offsetParent !== null);

   const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (popoverEl()?.contains(target) || target.closest?.(`[aria-controls="${id}"]`)) return;
      close();
   };

   // Escape inside the popover is handled by the popover itself; here it closes it from its toggle
   const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if ((document.activeElement as HTMLElement)?.closest?.(`[aria-controls="${id}"]`)) {
         e.preventDefault();
         close();
      }
   };

   const open = () => {
      if (isOpen.value) return;
      isOpen.value = true;
      document.addEventListener('mousedown', onPointerDown, true);
      document.addEventListener('keydown', onKeyDown);
   };

   const close = () => {
      if (!isOpen.value) return;
      const hadFocus = popoverEl()?.contains(document.activeElement);
      isOpen.value = false;
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);

      if (hadFocus && isKeyboardModality())
         nextTick(() => toggleEl()?.focus());
   };

   const toggle = () => {
      if (isOpen.value) close();
      else open();
   };

   onBeforeUnmount(() => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
   });

   return { id, isOpen, popover, open, close, toggle, toggleEl };
};
