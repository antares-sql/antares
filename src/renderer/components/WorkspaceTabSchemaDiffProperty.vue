<template>
   <tr>
      <th scope="row" :class="{ 'diff-nested': isNested }">
         {{ te(labelKey) ? t(labelKey) : property.name }}
      </th>
      <td v-for="side of SIDES" :key="side">
         <span v-if="property[side] === null" class="diff-none">{{ t('general.none') }}</span>
         <span v-else-if="isFlag">{{ t(`database.comparison.${property[side] === 'true' ? 'yes' : 'no'}`) }}</span>
         <code v-else>{{ property[side] }}</code>
      </td>
   </tr>
</template>

<script setup lang="ts">
import { DiffProperty } from 'common/interfaces/schemaDiff';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

/** Row of a property that is not the same in the two schemas */
const props = defineProps({
   property: { type: Object as PropType<DiffProperty>, required: true },
   /** Under the name of what it belongs to */
   isNested: { type: Boolean, default: false }
});
const { t, te } = useI18n();

const SIDES = ['source', 'target'] as const;
const labelKey = computed(() => `database.comparison.properties.${props.property.name}`);
/** The default of a boolean column is a value, not a flag */
const isFlag = computed(() => ['nullable', 'stored', 'constraint'].includes(props.property.name));
</script>

<style lang="scss" scoped>
.diff-nested {
  padding-left: 1.6rem !important;
  color: var(--text-muted);
}
</style>
