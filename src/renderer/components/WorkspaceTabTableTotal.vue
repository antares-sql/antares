<template>
   <div class="table-total">
      {{ t('database.total') }}:
      <b
         v-if="total.type === 'exact' && !isCounting"
         ref="exactTotal"
         tabindex="-1"
      >{{ localeString(total.count) }}</b>
      <button
         v-else
         ref="countButton"
         class="table-total-count"
         :disabled="disabled || (isCounting && !isCancelable)"
         :title="action"
         :aria-label="`${spokenTotal}: ${action}`"
         @click="isCounting ? emit('cancel') : emit('count')"
      >
         <BaseIcon
            v-if="isCounting"
            icon-name="refresh"
            class="rotate mr-1"
            :size="16"
         />
         <b>{{ prefix }} {{ localeString(total.count) }}</b>
      </button>
   </div>
</template>

<script setup lang="ts">
import { computed, nextTick, PropType, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useFilters } from '@/composables/useFilters';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { ShownTotal } from '@/libs/tableTotal';

const props = defineProps({
   total: { type: Object as PropType<ShownTotal>, required: true },
   /** All the rows are being counted */
   isCounting: { type: Boolean, default: false },
   /** The engine can stop a running query */
   isCancelable: { type: Boolean, default: false },
   disabled: { type: Boolean, default: false }
});

const emit = defineEmits<{ count: []; cancel: [] }>();

const { t } = useI18n();
const { localeString } = useFilters();

const exactTotal = useTemplateRef<HTMLElement>('exactTotal');
const countButton = useTemplateRef<HTMLButtonElement>('countButton');

const prefix = computed(() => ({ exact: '', estimate: '≈', more: '>', atLeast: '≥' })[props.total.type]);
const action = computed(() => props.isCounting
   ? t(props.isCancelable ? 'database.cancelCount' : 'database.countingRows')
   : t('database.countAllRows'));
const spokenTotal = computed(() => `${props.total.type === 'estimate' ? t('database.approximately') : prefix.value} ${localeString(props.total.count)}`);

// The number replaces the button: with the keyboard the focus goes to it, and it is announced
watch(() => props.isCounting, async (isCounting) => {
   if (isCounting || !isKeyboardModality() || !countButton.value?.contains(document.activeElement)) return;
   await nextTick();
   exactTotal.value?.focus();
});
</script>

<style lang="scss" scoped>
.table-total {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.table-total-count {
  display: flex;
  align-items: center;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;

  b {
    text-decoration: underline dotted;
    text-underline-offset: 0.2em;
  }

  &:hover:not(:disabled) {
    color: var(--primary-color);
  }

  &:disabled {
    cursor: default;

    b {
      text-decoration: none;
    }
  }
}
</style>
