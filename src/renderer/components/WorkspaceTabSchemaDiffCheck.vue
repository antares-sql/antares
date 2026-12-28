<template>
   <label
      class="form-checkbox diff-check"
      :class="{ 'disabled': state.isLocked }"
      :title="title"
      :aria-hidden="isInOption || undefined"
      @click.prevent.stop="toggle"
   >
      <input
         type="checkbox"
         :tabindex="isInOption ? -1 : undefined"
         :aria-label="label"
         :checked="state.state === 'all'"
         :indeterminate="state.state === 'some'"
         :disabled="state.isLocked"
      >
      <i class="form-icon" /><slot />
   </label>
</template>

<script setup lang="ts">
import { PropType } from 'vue';

import { SelectionState } from '@/libs/schemaMigration';

/** Whether a difference is in the migration script */
const props = defineProps({
   state: { type: Object as PropType<SelectionState>, required: true },
   label: { type: String, default: undefined },
   title: { type: String, default: undefined },
   /** In an option of a list, that has its own state for the screen readers and the keyboard */
   isInOption: { type: Boolean, default: false }
});
const emit = defineEmits(['toggle']);

const toggle = () => {
   if (!props.state.isLocked) emit('toggle', props.state.state !== 'all');
};
</script>

<style lang="scss" scoped>
.diff-check {
  flex: none;
  margin: 0;

  &:not(:has(> :nth-child(3))) {
    padding-right: 0;
  }

  &.disabled {
    opacity: 0.5;

    .form-icon {
      cursor: not-allowed;
    }
  }
}
</style>
