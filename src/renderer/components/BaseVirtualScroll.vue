<template>
   <div ref="root" class="vscroll-holder">
      <div
         class="vscroll-spacer"
         :style="{
            opacity: 0,
            clear: 'both',
            height: topHeight + 'px'
         }"
      />
      <slot :items="visibleItems" />
      <div
         class="vscroll-spacer"
         :style="{
            opacity: 0,
            clear: 'both',
            height: bottomHeight + 'px'
         }"
      />
   </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, Ref, ref, watch } from 'vue';

import { isOutOfWindow, needsNewWindow, VirtualWindow, virtualWindow } from '@/libs/virtualWindow';

const props = defineProps({
   items: Array,
   itemHeight: Number,
   visibleHeight: Number,
   /** Items rendered beyond each edge of the visible area */
   offset: {
      type: Number,
      default: 50
   },
   scrollElement: {
      type: HTMLDivElement,
      default: null
   }
});

const root = ref(null);
const topHeight: Ref<number> = ref(0);
const bottomHeight: Ref<number> = ref(0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const visibleItems: Ref<any[]> = ref([]);
const localScrollElement: Ref<HTMLDivElement> = ref(null);

/** Shortest time between two renders of a list dragged by its scrollbar, where every item is replaced each time */
const JUMP_INTERVAL = 120;

/** Items on the page now */
let rendered: VirtualWindow = { first: 0, last: 0 };
let renderedAt = 0;
let jumpTimeout: ReturnType<typeof setTimeout> = null;

const currentView = () => ({
   scrollTop: localScrollElement.value?.scrollTop,
   visibleHeight: props.visibleHeight,
   itemHeight: props.itemHeight,
   count: props.items.length,
   offset: props.offset
});

const updateWindow = () => {
   clearTimeout(jumpTimeout);
   jumpTimeout = null;
   renderedAt = performance.now();
   rendered = virtualWindow(currentView());
   visibleItems.value = props.items.slice(rendered.first, rendered.last);
   topHeight.value = rendered.first * props.itemHeight;
   bottomHeight.value = (props.items.length - rendered.last) * props.itemHeight;
};

// The browser sends one event per frame, before painting it
const checkScrollPosition = () => {
   const view = currentView();
   if (!needsNewWindow(rendered, view)) return;

   const wait = renderedAt + JUMP_INTERVAL - performance.now();
   if (wait <= 0 || !isOutOfWindow(rendered, view)) updateWindow();
   else jumpTimeout ??= setTimeout(updateWindow, wait);
};

const setScrollElement = () => {
   if (localScrollElement.value)
      localScrollElement.value.removeEventListener('scroll', checkScrollPosition);

   localScrollElement.value = props.scrollElement ? props.scrollElement : root.value;
   updateWindow();
   localScrollElement.value.addEventListener('scroll', checkScrollPosition);
};

watch(() => props.scrollElement, () => {
   setScrollElement();
});

onMounted(() => {
   setScrollElement();
});

onBeforeUnmount(() => {
   clearTimeout(jumpTimeout);
   localScrollElement.value.removeEventListener('scroll', checkScrollPosition);
});

defineExpose({
   updateWindow
});

</script>
