<template>
   <!-- For the mouse only: the keyboard scrolls by moving the focus, so it is hidden from screen readers -->
   <div
      v-if="thumb"
      class="overlay-scrollbar"
      :class="{'is-dragging': isDragging}"
      :style="{ insetInlineStart: `${thumb.offset}px`, width: `${thumb.size}px` }"
      aria-hidden="true"
      @mousedown.left.prevent.stop="startDrag"
   />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, PropType, ref } from 'vue';

import { scrollThumb, thumbDragScroll } from '@/libs/scrollThumb';

/**
 * Horizontal scrollbar drawn over the bottom edge of a scrolling element, so it takes no height from it.
 * Place it beside the element, in a `position: relative` parent of the same width with the `has-overlay-scrollbar`
 * class: it shows while the mouse is over that parent.
 */
const props = defineProps({
   /** Gives the scrolling element, read once mounted */
   target: { type: Function as PropType<() => HTMLElement>, required: true }
});

const thumb = ref<{ size: number; offset: number }>(null);
const isDragging = ref(false);

let element: HTMLElement;
let resizeObserver: ResizeObserver;
let childrenObserver: MutationObserver;
let dragStart: { x: number; scrollLeft: number } = null;

const update = () => {
   thumb.value = scrollThumb(element);
};

/** The content has no size of its own to observe: its children are */
const observeChildren = () => {
   resizeObserver.disconnect();
   resizeObserver.observe(element);
   for (const child of element.children) resizeObserver.observe(child);
   update();
};

const onDrag = (event: MouseEvent) => {
   element.scrollLeft = dragStart.scrollLeft + thumbDragScroll(event.clientX - dragStart.x, element);
};

const stopDrag = () => {
   window.removeEventListener('mousemove', onDrag);
   window.removeEventListener('mouseup', stopDrag);
   isDragging.value = false;
};

const startDrag = (event: MouseEvent) => {
   dragStart = { x: event.clientX, scrollLeft: element.scrollLeft };
   isDragging.value = true;
   window.addEventListener('mousemove', onDrag);
   window.addEventListener('mouseup', stopDrag);
};

onMounted(() => {
   element = props.target();
   if (!element) return;

   resizeObserver = new ResizeObserver(update);
   childrenObserver = new MutationObserver(observeChildren);
   childrenObserver.observe(element, { childList: true });
   element.addEventListener('scroll', update, { passive: true });
   observeChildren();
});

onBeforeUnmount(() => {
   stopDrag();
   resizeObserver?.disconnect();
   childrenObserver?.disconnect();
   element?.removeEventListener('scroll', update);
});
</script>

<style lang="scss">
.has-overlay-scrollbar {
  position: relative;

  // The scrolling element: its own scrollbar would take height from it
  > .hide-scrollbar::-webkit-scrollbar {
    display: none;
  }

  > .overlay-scrollbar {
    position: absolute;
    bottom: 0;
    height: 4px;
    z-index: 10; // over the new tab button, fixed on the end of the tab bar
    border-radius: calc(var(--radius) / 2);
    background: var(--scrollbar-thumb);
    opacity: 0;
    transition: opacity 0.2s;

    &:hover,
    &.is-dragging {
      background: var(--scrollbar-thumb-hover);
    }
  }

  &:hover > .overlay-scrollbar,
  > .overlay-scrollbar.is-dragging {
    opacity: 1;
  }
}
</style>
