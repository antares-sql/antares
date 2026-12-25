<template>
   <!-- With the keyboard: "Fit width to content" in the menu of the title -->
   <div
      class="column-resizer"
      :class="{ active: isDragging }"
      aria-hidden="true"
      @pointerdown="startDrag"
      @mousedown.prevent
      @dblclick.stop="emit('fit')"
   />
</template>

<script setup lang="ts">
import { ref } from 'vue';

import { draggedWidth } from '@/libs/columnWidths';

/**
 * Border between two columns, next to the `.column-resizable` of a `.th`: dragged to resize the column, double clicked
 * to fit its content. The widths are kept by the table (useColumnWidths, useRenderedColumnWidths).
 */
const emit = defineEmits(['resize', 'fit']);

const isDragging = ref(false);

const startDrag = (event: PointerEvent) => {
   if (event.button !== 0) return;
   const handle = event.currentTarget as HTMLElement;
   const start = handle.parentElement.querySelector('.column-resizable').getBoundingClientRect().width;
   const isRtl = document.documentElement.dir === 'rtl';
   let hasMoved = false;
   handle.setPointerCapture(event.pointerId);
   isDragging.value = true;

   const move = ({ clientX }: PointerEvent) => {
      if (clientX === event.clientX && !hasMoved) return;
      hasMoved = true;
      emit('resize', draggedWidth(start, clientX - event.clientX, isRtl));
   };
   const stop = () => {
      isDragging.value = false;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('lostpointercapture', stop);
   };
   handle.addEventListener('pointermove', move);
   handle.addEventListener('lostpointercapture', stop);
};
</script>

<style lang="scss" scoped>
// More specific than the padding and the width of `.th > div` in main.scss
.table .th > .column-resizer {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 1;
  width: 7px;
  min-width: 0;
  padding: 0;
  cursor: col-resize;
  touch-action: none;

  &:hover,
  &.active {
    background: linear-gradient(var(--primary-color), var(--primary-color)) right / 2px 100% no-repeat;
  }
}
</style>
