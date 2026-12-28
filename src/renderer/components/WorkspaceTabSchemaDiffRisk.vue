<template>
   <div class="diff-risk">
      <BaseIcon
         class="mr-1"
         :class="`diff-risk-${risk}`"
         icon-name="alert-triangle"
         :size="16"
      />
      <span><b>{{ t(`database.comparison.risks.${risk}`) }}</b>: {{ reasons.map(reason => t(`database.comparison.reasons.${reason}`)).join('; ') }}</span>
   </div>
</template>

<script setup lang="ts">
import { DiffRisk, DiffRiskReason } from 'common/interfaces/schemaDiff';
import { PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';

/** What could happen to the rows of the destination, made equal to the source */
defineProps({
   risk: { type: String as PropType<Exclude<DiffRisk, 'safe'>>, required: true },
   reasons: { type: Array as PropType<DiffRiskReason[]>, required: true }
});
const { t } = useI18n();
</script>

<style lang="scss" scoped>
.diff-risk {
  display: flex;
  align-items: center;
  font-size: 0.7rem;
  overflow-wrap: anywhere;

  > .antares-icon {
    flex: none;
  }
}
</style>
