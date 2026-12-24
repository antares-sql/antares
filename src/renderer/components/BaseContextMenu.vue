<template>
   <div class="context" :class="[{ 'bottom': isBottom }, { 'right': isRight }]">
      <a
         class="context-overlay"
         aria-hidden="true"
         @click="close"
         @contextmenu.prevent.stop="reopenAt"
      />
      <div
         ref="contextContent"
         class="context-container"
         role="menu"
         :style="position"
      >
         <slot />
      </div>
   </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, Ref, ref } from 'vue';

import { isKeyboardModality } from '@/libs/a11y/inputModality';

const contextContent: Ref<HTMLDivElement> = ref(null);
const contextSize: Ref<{height: number; width: number; subHeight?: number; subWidth?: number}> = ref(null);
const isBottom: Ref<boolean> = ref(false);
const isRight: Ref<boolean> = ref(false);
const props = defineProps<{
   contextEvent: MouseEvent;
   /**
    * Opened with the mouse, the focus stays on the element the menu was opened on (e.g. a field, whose selection
    * is hidden when it loses the focus): the arrow keys move it into the menu, any other key closes the menu
    */
   keepFocus?: boolean;
}>();
const emit = defineEmits(['close-context']);
const isRtl = document.documentElement.dir === 'rtl';

/**
 * Where the menu opens: the pointer, or for a menu opened with the keyboard (context menu key, Shift+F10)
 * the bottom start corner of the focused element, since such events don't carry pointer coordinates
 */
const origin = (event: MouseEvent) => {
   const target = event.target as HTMLElement;
   const fromKeyboard = event.button !== 2 && !(event.clientX || event.clientY);
   if (fromKeyboard && target?.getBoundingClientRect) {
      const rect = target.getBoundingClientRect();
      const inset = Math.min(rect.width / 2, 40);
      return { clientX: isRtl ? rect.right - inset : rect.left + inset, clientY: rect.bottom };
   }
   return { clientX: event.clientX, clientY: event.clientY };
};

const position = computed(() => {
   let topCord = '0px';
   let leftCord = '0px';

   if (props.contextEvent) {
      const { clientY, clientX } = origin(props.contextEvent);
      topCord = `${clientY + 2}px`;
      leftCord = `${clientX + 5}px`;

      if (contextSize.value) {
         if (clientY + (contextSize.value.height < 200 ? 200 : contextSize.value.height) + 5 >= window.innerHeight) {
            topCord = `${clientY + 3 - contextSize.value.height}px`;
            isBottom.value = true;
         }

         if (clientY + contextSize.value.subHeight + contextSize.value.height >= window.innerHeight)
            isBottom.value = true;

         if (isRtl) {
            // Mirrored: the menu opens on the left of the pointer, submenus on its left side.
            // `right` (from the stylesheet mirrored for RTL) moves submenus to the other side
            leftCord = `${clientX - contextSize.value.width - 5}px`;

            if (clientX - contextSize.value.width - 5 <= 0) {
               leftCord = `${clientX}px`;
               isRight.value = true;
            }

            if (clientX - contextSize.value.subWidth - contextSize.value.width <= 0)
               isRight.value = true;
         }
         else {
            if (clientX + contextSize.value.width + 5 >= window.innerWidth) {
               leftCord = `${clientX - contextSize.value.width}px`;
               isRight.value = true;
            }

            if (clientX + contextSize.value.subWidth + contextSize.value.width >= window.innerWidth)
               isRight.value = true;
         }
      }
   }

   return {
      top: topCord,
      left: leftCord
   };
});

const close = () => {
   emit('close-context');
};

/**
 * Right click outside the menu: closes it and, once it is gone, passes the click to the element under the
 * pointer, which opens its own menu there (as in native menus) instead of needing a second click
 */
const reopenAt = (event: MouseEvent) => {
   const { clientX, clientY, screenX, screenY, shiftKey, ctrlKey, altKey, metaKey } = event;
   close();
   nextTick(() => {
      const target = document.elementFromPoint(clientX, clientY);
      if (!target || target.closest('.context')) return; // Menu still open, or another one under the pointer
      target.dispatchEvent(new MouseEvent('contextmenu', {
         bubbles: true,
         cancelable: true,
         composed: true,
         view: window,
         button: 2,
         buttons: 2,
         clientX,
         clientY,
         screenX,
         screenY,
         shiftKey,
         ctrlKey,
         altKey,
         metaKey
      }));
   });
};

// Element focused before the menu opened: it gets the focus back on close
const previousFocus = document.activeElement as HTMLElement;

/** Items of the menu level that contains `item` (the main menu or a submenu) */
const levelItems = (level: Element) => [...level.querySelectorAll<HTMLElement>('.context-element')]
   .filter(el => el.parentElement.closest('.context-submenu, .context-container') === level && !el.classList.contains('disabled'));

const focusItem = (el: HTMLElement) => {
   if (!el) return;
   if (!el.hasAttribute('tabindex')) el.tabIndex = -1; // Items rendered after the menu opened
   el.focus();
};

const currentLevel = () => {
   const active = document.activeElement as HTMLElement;
   if (!contextContent.value?.contains(active) || !active.classList.contains('context-element')) return null;
   return active.parentElement.closest('.context-submenu, .context-container');
};

const moveFocus = (step: 1 | -1 | 'first' | 'last') => {
   const level = currentLevel() || contextContent.value;
   const items = levelItems(level);
   if (!items.length) return;
   const index = items.indexOf(document.activeElement as HTMLElement);
   let next: HTMLElement;
   if (step === 'first') next = items[0];
   else if (step === 'last') next = items[items.length - 1];
   else if (index === -1) next = step === 1 ? items[0] : items[items.length - 1]; // Focus still out of the menu
   else next = items[(index + step + items.length) % items.length];
   focusItem(next);
};

const onKey = (e: KeyboardEvent) => {
   // A dialog opened from a menu item (e.g. a delete confirmation) is a child of the menu: its keys are its own,
   // closing the menu would close the dialog too
   const target = e.target as HTMLElement;
   if (!contextContent.value?.contains(target) && target !== previousFocus && target.closest?.('.modal')) return;
   const active = document.activeElement as HTMLElement;
   const isItem = contextContent.value?.contains(active) && active.classList.contains('context-element');

   // Focus kept on the element the menu was opened on (keepFocus): only the menu keys are the menu's
   if (!contextContent.value?.contains(active) && !['Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) close();
      return;
   }

   e.stopPropagation();
   const isRtl = getComputedStyle(contextContent.value).direction === 'rtl';
   const forward = isRtl ? 'ArrowLeft' : 'ArrowRight';
   const backward = isRtl ? 'ArrowRight' : 'ArrowLeft';

   switch (e.key) {
      case 'Escape':
      case 'Tab':
         e.preventDefault();
         close();
         break;
      case 'ArrowDown':
         e.preventDefault();
         moveFocus(1);
         break;
      case 'ArrowUp':
         e.preventDefault();
         moveFocus(-1);
         break;
      case 'Home':
         e.preventDefault();
         moveFocus('first');
         break;
      case 'End':
         e.preventDefault();
         moveFocus('last');
         break;
      case forward: {
         const submenu = isItem && active.querySelector(':scope > .context-submenu');
         if (submenu) {
            e.preventDefault();
            focusItem(levelItems(submenu)[0]);
         }
         break;
      }
      case backward: {
         const parentItem = isItem && active.closest('.context-submenu')?.closest<HTMLElement>('.context-element');
         if (parentItem) {
            e.preventDefault();
            focusItem(parentItem);
         }
         break;
      }
      case 'Enter':
      case ' ':
         if (isItem) {
            e.preventDefault();
            const submenu = active.querySelector(':scope > .context-submenu');
            if (submenu) focusItem(levelItems(submenu)[0]);
            else active.click();
         }
         break;
   }
};

// Capture phase: the menu handles its keys before the window listeners of the views below it (e.g. Esc of a dialog)
window.addEventListener('keydown', onKey, true);

onMounted(() => {
   if (contextContent.value) {
      contextSize.value = contextContent.value.getBoundingClientRect();

      const submenus = contextContent.value.querySelectorAll<HTMLDivElement>('.context-submenu');

      for (const submenu of submenus) {
         const submenuSize = submenu.getBoundingClientRect();

         if (!contextSize.value.subHeight || submenuSize.height > contextSize.value.subHeight)
            contextSize.value.subHeight = submenuSize.height;
         if (!contextSize.value.subWidth || submenuSize.width > contextSize.value.subWidth)
            contextSize.value.subWidth = submenuSize.width;
         submenu.setAttribute('role', 'menu');
      }

      for (const item of contextContent.value.querySelectorAll<HTMLElement>('.context-element')) {
         item.setAttribute('role', 'menuitem');
         item.tabIndex = -1;
         if (item.querySelector(':scope > .context-submenu')) item.setAttribute('aria-haspopup', 'menu');
         if (item.classList.contains('disabled')) item.setAttribute('aria-disabled', 'true');
      }

      if (!props.keepFocus || isKeyboardModality()) moveFocus('first');
   }
});

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey, true);
   if (!isKeyboardModality()) return;
   if (previousFocus?.isConnected && contextContent.value?.contains(document.activeElement))
      previousFocus.focus();
   else {
      // Closed together with a dialog opened from one of its items: the focus is lost when the dialog goes away
      requestAnimationFrame(() => {
         if (previousFocus?.isConnected && document.activeElement === document.body) previousFocus.focus();
      });
   }
});
</script>

<style lang="scss">
.context {
   display: flex;
   font-size: 0.7rem; // Same size as the explorer tree
   line-height: 1rem;
   z-index: 400;
   justify-content: center;
   align-items: center;
   overflow: hidden;
   position: fixed;
   height: 100vh;
   right: 0;
   top: 0;
   left: 0;
   bottom: 0;

   &:not(.bottom) .context-submenu {
      top: calc(-0.15rem - var(--border-width));
   }

   &.bottom .context-submenu {
      bottom: calc(-0.15rem - var(--border-width));
   }

   &:not(.right) .context-submenu {
      left: 100%;
   }

   &.right .context-submenu {
      right: 100%;
   }

   .context-container {
      min-width: 100px;
      z-index: 10;
      padding: 0.15rem 0;
      background: var(--context-bg);
      border-radius: $border-radius;
      border: var(--border-width) solid var(--context-border);
      display: flex;
      flex-direction: column;
      position: absolute;
      pointer-events: initial;

      // Between groups of actions
      .context-separator {
         height: var(--border-width);
         margin: 0.1rem 0.4rem;
         background: var(--context-border);
      }

      .context-element {
         display: flex;
         align-items: center;
         margin: 0 0.2rem;
         padding: 0.15rem 0.4rem;
         border-radius: $border-radius;
         cursor: pointer;
         justify-content: space-between;
         position: relative;
         white-space: nowrap;

         > .d-flex {
            align-items: center;
         }

         // Icons at 16px whatever size the item asks for, centered on the label
         // (`!important` beats the `mt-1` utility the items put on them)
         .antares-icon {
            width: 0.8rem;
            height: 0.8rem;
            margin-top: 0 !important;
            flex-shrink: 0;
         }

         .context-submenu {
            border-radius: $border-radius;
            border: var(--border-width) solid var(--context-border);
            opacity: 0;
            visibility: hidden;
            transition: opacity 0.2s;
            position: absolute;
            min-width: 100px;
            padding: 0.15rem 0;
            background: var(--context-bg);
         }

         // Destructive actions (empty, delete): in the error color, after a separator
         &.is-danger {
            color: $error-color;
         }

         &:hover,
         :root:not([data-input-modality="pointer"]) &:focus-within {
            .context-submenu {
               display: block;
               visibility: visible;
               opacity: 1;
            }
         }
      }
   }

   .context-overlay {
      background: transparent;
      bottom: 0;
      cursor: default;
      display: block;
      left: 0;
      position: absolute;
      right: 0;
      top: 0;
   }
}

.disabled {
   pointer-events: none;
   filter: grayscale(100%);
   opacity: 0.5;
}

/* Not available now, with the reason in a tooltip (e.g. in use by a background task): hover still works */
.context-element.is-busy {
   filter: grayscale(100%);
   opacity: 0.5;
   cursor: not-allowed;
}
</style>
