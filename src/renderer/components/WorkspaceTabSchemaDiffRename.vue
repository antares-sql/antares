<template>
   <BaseSelect
      class="form-select select-sm diff-rename"
      :model-value="rename.chosen"
      :options="options"
      :aria-label="`${rename.to}: ${t('general.name')}`"
      @update:model-value="emit('change', $event)"
   />
</template>

<script setup lang="ts">
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseSelect from '@/components/BaseSelect.vue';
import { RenameChoice } from '@/libs/schemaMigration';

/** Only the user knows whether something new is something of before with another name */
const props = defineProps({
   rename: { type: Object as PropType<RenameChoice>, required: true }
});
const emit = defineEmits(['change']);
const { t } = useI18n();

const options = computed(() => [
   { value: '', label: t('database.comparison.notRenamed') },
   ...props.rename.from.map(name => ({ value: name, label: t('database.comparison.renamedFrom', { name }) }))
]);
</script>

<style lang="scss" scoped>
.diff-rename {
  max-width: 16rem;
}
</style>
