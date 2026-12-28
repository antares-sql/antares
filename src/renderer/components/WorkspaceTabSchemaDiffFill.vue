<template>
   <div class="diff-fill">
      <span>{{ t('database.comparison.existingRows') }}</span>
      <input
         class="form-input input-sm"
         type="text"
         spellcheck="false"
         :value="fill && 'value' in fill ? fill.value : ''"
         :placeholder="t('database.comparison.sqlValue')"
         :disabled="isNullable"
         :aria-label="`${name}: ${t('database.comparison.existingRows')}`"
         @input="onInput(($event.target as HTMLInputElement).value)"
      >
      <label class="form-checkbox m-0" @click.prevent="emit('change', isNullable ? undefined : { nullable: true })">
         <input type="checkbox" :checked="isNullable">
         <i class="form-icon" /> {{ t('database.comparison.createNullable') }}
      </label>
   </div>
</template>

<script setup lang="ts">
import { ColumnFill } from 'common/interfaces/schemaDiff';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

/** What the rows already there get in a new required column */
const props = defineProps({
   name: { type: String, required: true },
   fill: { type: Object as PropType<ColumnFill>, default: undefined }
});
const emit = defineEmits(['change']);
const { t } = useI18n();

const isNullable = computed(() => !!props.fill && 'nullable' in props.fill);
const onInput = (value: string) => emit('change', value ? { value } : undefined);
</script>

<style lang="scss" scoped>
.diff-fill {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem 0.4rem;

  .form-input {
    flex: 0 1 12rem;
    min-width: 6rem;
  }
}
</style>
