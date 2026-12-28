<template>
   <div class="diff-risk">
      <BaseIcon
         class="mr-1"
         :class="`diff-risk-${checked.state}`"
         :icon-name="RISK_ICONS[checked.state]"
         :size="16"
      />
      <span><b>{{ t(`database.comparison.risks.${checked.state}`) }}</b>{{ checked.parts.length ? ': ' : '' }}{{ checked.parts.map(partText).join('; ') }}</span>
   </div>
</template>

<script setup lang="ts">
import { DataCheck, DiffRisk, DiffRiskReason } from 'common/interfaces/schemaDiff';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useRiskText } from '@/composables/useRiskText';
import { checkedRisk, RISK_ICONS } from '@/libs/rowChecks';

/** What could happen to the rows of the destination, made equal to the source */
const props = defineProps({
   risk: { type: String as PropType<Exclude<DiffRisk, 'safe'>>, required: true },
   reasons: { type: Array as PropType<DiffRiskReason[]>, required: true },
   /** How many rows, if they were counted */
   checks: { type: Array as PropType<DataCheck[]>, default: undefined }
});
const { t } = useI18n();
const { partText } = useRiskText();

const checked = computed(() => checkedRisk(props.risk, props.reasons, props.checks));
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
