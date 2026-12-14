<template>
   <svg
      class="workspace-ai-waves"
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
   >
      <path
         v-for="(wave, i) in AI_WAVES"
         :key="i"
         :ref="el => { paths[i] = el as SVGPathElement; }"
         :d="wavePath(wave, 0, 100, 20)"
         :style="{ opacity: OPACITIES[i] }"
      />
   </svg>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';

import { AI_WAVES, wavePath } from '@/libs/ai/waves';
import { isReducedMotion } from '@/libs/reducedMotion';

/** The waves of a tab the AI agent is working on: drawn every frame while mounted (only during a turn) */
const OPACITIES = [0.2, 0.16, 0.12];
const paths: SVGPathElement[] = [];
let frame = 0;
let start = 0;

const draw = (now: number) => {
   const t = (now - start) / 1000;
   AI_WAVES.forEach((wave, i) => paths[i]?.setAttribute('d', wavePath(wave, t, 100, 20)));
   frame = requestAnimationFrame(draw);
};

onMounted(() => {
   // Reduced motion: the waves stay still
   if (isReducedMotion()) return;
   start = performance.now();
   frame = requestAnimationFrame(draw);
});

onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>

<style lang="scss">
.workspace-ai-waves {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  width: 100%;
  height: 65%;
  pointer-events: none;
  fill: var(--primary-color);
}
</style>
