<template>
   <div class="panel-body py-0">
      <form class="form-horizontal" @submit.prevent>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">
                  {{ t('ai.connectionAccess') }}
               </label>
            </div>
            <div class="column col-7 col-sm-12">
               <label class="form-switch d-inline-block" @click.prevent="toggle">
                  <input type="checkbox" :checked="enabled">
                  <i class="form-icon" />
               </label>
               <p class="ai-access-hint form-input-hint m-0">
                  {{ t('ai.connectionAccessDescription') }}
               </p>
            </div>
         </div>
         <fieldset class="m-0" :disabled="!enabled">
            <slot :enabled="enabled" />
         </fieldset>
      </form>
   </div>
</template>

<script setup lang="ts">
import { AiConnectionPolicy } from 'common/interfaces/ai';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { AI_STRUCTURE_ONLY, isAiAllowed } from '@/libs/ai/agentSettings';

const { t } = useI18n();

const props = defineProps<{ modelValue?: Partial<AiConnectionPolicy> }>();
const emit = defineEmits<{(event: 'update:modelValue', value: Partial<AiConnectionPolicy> | undefined): void }>();

/** AI agent access to this connection: structure only */
const enabled = computed(() => isAiAllowed(props.modelValue));

// Turning the agent off keeps the excluded tables, ready for when it is turned on again
const toggle = () => {
   const excludedTables = props.modelValue?.excludedTables ?? [];
   if (enabled.value)
      emit('update:modelValue', excludedTables.length ? { preset: 'off', excludedTables } : undefined);
   else
      emit('update:modelValue', { ...AI_STRUCTURE_ONLY, excludedTables });
};
</script>

<style lang="scss" scoped>
// Wraps within the column without widening the panel
.ai-access-hint {
  width: 0;
  min-width: 100%;
}
</style>
