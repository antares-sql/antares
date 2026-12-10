<template>
   <div
      v-if="row.kind === 'header'"
      :id="headerId(row.group)"
      class="command-palette-header"
      role="presentation"
   >
      {{ t(`commandPalette.groups.${row.group}`) }}
   </div>
   <div
      v-else
      :id="`command-palette-option-${row.index}`"
      class="command-palette-option"
      :class="{ active: row.index === activeIndex }"
      role="option"
      :aria-selected="row.index === activeIndex"
      :aria-setsize="optionCount"
      :aria-posinset="row.index + 1"
      :aria-describedby="headerId(row.group)"
      @mousemove="row.index !== activeIndex && emit('hover', row.index)"
      @click="emit('run', row.index)"
   >
      <BaseIcon
         :icon-name="row.result.item.icon"
         class="command-palette-option-icon"
         :size="16"
      />
      <span class="command-palette-option-label" v-html="highlightMatch(row.result.item.label, row.result.indices)" />
      <span v-if="row.result.item.detail" class="command-palette-option-detail">{{ row.result.item.detail }}</span>
      <span
         v-if="row.result.item.keys"
         class="command-palette-option-keys"
         v-html="parseKeys(row.result.item.keys)"
      />
   </div>
</template>

<script setup lang="ts">
import { PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useFilters } from '@/composables/useFilters';
import { highlightMatch } from '@/libs/commandPalette/fuzzy';
import type { PaletteRow } from '@/libs/commandPalette/results';

defineProps({
   row: { type: Object as PropType<PaletteRow>, required: true },
   activeIndex: { type: Number, required: true },
   optionCount: { type: Number, required: true }
});

const emit = defineEmits<{
   hover: [index: number];
   run: [index: number];
}>();

const { t } = useI18n();
const { parseKeys: formatKeys } = useFilters();

const parseKeys = (keys: string[]) => formatKeys(keys as unknown as Record<number, string>[]);
const headerId = (group: string) => `command-palette-header-${group}`;
</script>
