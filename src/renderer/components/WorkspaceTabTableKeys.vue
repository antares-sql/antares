<template>
   <BaseIcon
      v-for="type in types"
      :key="type"
      :icon-name="type === 'FOREIGN' ? 'key+arrow' : 'key'"
      :size="14"
      class="column-key"
      :class="`key-${type}`"
   />
</template>

<script setup lang="ts">
import { TableField } from 'common/interfaces/antares';
import { computed, PropType } from 'vue';

import BaseIcon from '@/components/BaseIcon.vue';
import { columnKeyTypes } from '@/libs/columnKeys';

/** Icons of the keys and indexes of a column of a result, one for each type. Their names are in the tooltip of the column */
const props = defineProps({
   field: { type: Object as PropType<TableField>, required: true }
});

const types = computed(() => columnKeyTypes(props.field));
</script>
