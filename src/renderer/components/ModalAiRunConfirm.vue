<template>
   <ConfirmModal
      size="medium"
      :confirm-text="t('general.run')"
      :confirm-disabled="!confirmed"
      :disable-autofocus="required.kind === 'type'"
      :destructive="infos.some(info => info.destructive)"
      @confirm="emit('confirm')"
      @hide="emit('close')"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="chat+spark"
               class="mr-1"
               :size="24"
            /> {{ t('ai.runAgentSql') }}
         </div>
      </template>
      <template #body>
         <p class="mb-2">
            {{ t('ai.runSummary', { summary: summaryText }) }}
         </p>
         <ul class="ai-run-statements">
            <li
               v-for="(info, i) in infos"
               :key="i"
               :class="{ 'text-error': info.destructive }"
            >
               <strong>{{ label(info) }}</strong>
               <span v-if="info.object"> · {{ info.object }}</span>
            </li>
         </ul>
         <template v-if="required.kind === 'type'">
            <p class="text-error mb-1">
               {{ t('ai.destructiveWarning') }}
            </p>
            <div
               v-for="(name, i) in required.names"
               :key="name"
               class="form-group"
            >
               <label class="form-label" :for="`ai-confirm-${i}`">{{ t('ai.typeToConfirm', { name }) }}</label>
               <input
                  :id="`ai-confirm-${i}`"
                  :ref="el => { if (i === 0) firstInput = el as HTMLInputElement; }"
                  v-model="typed[name]"
                  class="form-input"
                  type="text"
                  autocomplete="off"
                  spellcheck="false"
               >
            </div>
         </template>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { ClientCode } from 'common/interfaces/antares';
import { StatementInfo, summarizeStatements, summaryCounts } from 'common/libs/sqlStatementSummary';
import { computed, nextTick, onMounted, PropType, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { isConfirmed, requiredConfirmation } from '@/libs/ai/runConfirm';

const props = defineProps({
   sql: { type: String, required: true },
   client: { type: String as PropType<ClientCode>, required: true }
});

const emit = defineEmits(['confirm', 'close']);
const { t } = useI18n();

const infos = computed(() => summarizeStatements(props.sql, props.client));
const required = computed(() => requiredConfirmation(infos.value));
const typed = reactive<Record<string, string>>({});
const confirmed = computed(() => isConfirmed(required.value, typed));
const firstInput = ref<HTMLInputElement>(null);

const summaryText = computed(() => Object.entries(summaryCounts(infos.value)).map(([kind, n]) => `${n} ${kind}`).join(', '));
const label = (info: StatementInfo) => info.noWhere ? `${info.kind.toUpperCase()} without WHERE` : info.kind.toUpperCase();

onMounted(() => {
   if (required.value.kind === 'type') nextTick(() => firstInput.value?.focus());
});
</script>

<style scoped>
.ai-run-statements {
  max-height: 12rem;
  overflow: auto;
  margin: 0 0 0.6rem;
}
</style>
