<template>
   <div ref="root" :class="{ 'toolbar-compact': level > 0, 'toolbar-narrow': level === 2 }">
      <slot />
   </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, provide, readonly, Ref, ref } from 'vue';

import { TOOLBAR_LEVEL } from '@/libs/toolbar';

/**
 * Toolbar of a tab. When the room ends:
 * 1. every button with an icon hides its text (kept for screen readers): give it a `title`, or it can't be told by mouse users;
 * 2. only if that is not enough, the secondary actions (`BaseToolbarOverflow`) go into a "more actions" (⋯) menu, or the
 *    toolbar takes two rows (`.toolbar-narrow`, in the styles of the one that does it).
 * The widths are measured, so it works with every language and text size.
 */
const root: Ref<HTMLDivElement> = ref(null);
const level: Ref<0 | 1 | 2> = ref(0);
provide(TOOLBAR_LEVEL, readonly(level));

/** Room left between the two sides of the toolbar */
const MIN_GAP = 8;

let observer: ResizeObserver = null;
let isChecking = false;

const fits = () => {
   const style = getComputedStyle(root.value);
   const children = [...root.value.children];
   const available = root.value.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
   const gaps = Math.max(parseFloat(style.columnGap) || 0, MIN_GAP) * (children.length - 1);
   return children.reduce((acc, el) => acc + el.scrollWidth, gaps) <= available + 1;
};

/** The first level that fits, starting from the widest one */
const check = async () => {
   if (isChecking || !root.value?.clientWidth) return; // clientWidth is 0 in hidden tabs
   isChecking = true;
   for (const next of [0, 1, 2] as const) {
      level.value = next;
      await nextTick();
      if (!root.value || fits()) break;
   }
   isChecking = false;
};

onMounted(() => {
   observer = new ResizeObserver(() => check());
   observer.observe(root.value);
   for (const child of root.value.children)
      observer.observe(child);
   check();
});

onBeforeUnmount(() => observer?.disconnect());
</script>

<style lang="scss">
// The numbers next to a text (`aria-hidden`, e.g. the active filters) stay
.toolbar-compact .btn:not(.toolbar-overflow-menu .btn) {
  > .antares-icon ~ span:not([aria-hidden]) {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
  }

  &:has(> .antares-icon ~ span) > .antares-icon:first-child {
    margin-right: 0 !important;
  }
}
</style>
