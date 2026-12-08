<template>
   <ConfirmModal
      size="medium"
      :confirm-text="t('general.save')"
      :close-on-confirm="false"
      @confirm="save"
      @hide="emit('close')"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="chat+spark"
               class="mr-1"
               :size="24"
            /> {{ isNew ? t('ai.newAgent') : t('ai.editAgent', { name: agent.name }) }}
         </div>
      </template>
      <template #body>
         <form class="form-horizontal" @submit.prevent="save">
            <div class="form-group">
               <div class="col-4 col-sm-12">
                  <label class="form-label">{{ t('general.name') }}</label>
               </div>
               <div class="col-8 col-sm-12">
                  <input
                     v-model="draft.name"
                     class="form-input"
                     type="text"
                  >
               </div>
            </div>
            <div class="form-group">
               <div class="col-4 col-sm-12">
                  <label class="form-label">{{ preset ? t('ai.executablePath') : t('ai.command') }}</label>
               </div>
               <div class="col-8 col-sm-12">
                  <input
                     v-model="draft.command"
                     class="form-input"
                     type="text"
                     :placeholder="preset?.command"
                     spellcheck="false"
                  >
                  <p v-if="preset" class="form-input-hint">
                     {{ t('ai.executablePathHint') }}
                  </p>
               </div>
            </div>
            <div class="form-group">
               <div class="col-4 col-sm-12">
                  <label class="form-label">{{ preset ? t('ai.extraArguments') : t('ai.arguments') }}</label>
               </div>
               <div class="col-8 col-sm-12">
                  <textarea
                     v-model="argsText"
                     class="form-input"
                     rows="2"
                     spellcheck="false"
                     :placeholder="t('ai.onePerLine')"
                  />
               </div>
            </div>
            <div class="form-group">
               <div class="col-4 col-sm-12">
                  <label class="form-label">{{ t('ai.environment') }}</label>
               </div>
               <div class="col-8 col-sm-12">
                  <textarea
                     v-model="envText"
                     class="form-input"
                     rows="2"
                     spellcheck="false"
                     placeholder="KEY=value"
                  />
               </div>
            </div>
            <div v-if="preset" class="text-small">
               <p class="mb-1">
                  {{ t('ai.installWith') }} <code>{{ preset.install }}</code>
               </p>
               <p class="mb-1">
                  {{ t('ai.loginWith') }} <code>{{ preset.login }}</code>
               </p>
            </div>
            <p v-else class="text-small text-warning">
               {{ t('ai.customAgentWarning') }}
            </p>
            <ul v-if="errors.length" class="text-error text-small">
               <li v-for="error in errors" :key="error">
                  {{ error }}
               </li>
            </ul>
         </form>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { AiAgentConfig } from 'common/interfaces/ai';
import { AGENT_PRESETS } from 'common/libs/aiAgentPresets';
import { computed, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { formatEnv, parseArgs, parseEnv, validateAgent } from '@/libs/ai/agentSettings';

const props = defineProps({
   agent: { type: Object as PropType<AiAgentConfig>, required: true },
   isNew: { type: Boolean, default: false }
});

const emit = defineEmits(['save', 'close']);
const { t } = useI18n();

const draft = ref<AiAgentConfig>(JSON.parse(JSON.stringify(props.agent)));
const argsText = ref(props.agent.args.join('\n'));
const envText = ref(formatEnv(props.agent.env));
const errors = ref<string[]>([]);
const preset = computed(() => AGENT_PRESETS.find(p => p.id === draft.value.preset));

const save = () => {
   const { env, invalid } = parseEnv(envText.value);
   const agent: AiAgentConfig = {
      ...draft.value,
      // An empty executable path of a preset falls back to its command
      command: draft.value.command.trim() || preset.value?.command || '',
      args: parseArgs(argsText.value),
      env
   };
   errors.value = [
      ...validateAgent(agent).map(key => t(key)),
      ...invalid.map(line => t('ai.invalidEnvLine', { line }))
   ];
   if (errors.value.length) return;
   emit('save', agent);
};
</script>
