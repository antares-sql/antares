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
            /> {{ isNew ? (isOllama ? t('ai.newOllamaAgent') : t('ai.newAgent')) : t('ai.editAgent', { name: agent.name }) }}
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
            <template v-if="isOllama">
               <div class="form-group">
                  <div class="col-4 col-sm-12">
                     <label class="form-label">{{ t('ai.ollamaAddress') }}</label>
                  </div>
                  <div class="col-8 col-sm-12">
                     <input
                        v-model="draft.endpoint"
                        class="form-input"
                        type="text"
                        spellcheck="false"
                        @change="loadModels"
                     >
                  </div>
               </div>
               <div class="form-group">
                  <div class="col-4 col-sm-12">
                     <label class="form-label">{{ t('ai.model') }}</label>
                  </div>
                  <div class="col-8 col-sm-12 input-group">
                     <BaseSelect
                        v-model="draft.model"
                        class="form-select"
                        :options="models.map(name => ({ name }))"
                        option-track-by="name"
                        option-label="name"
                        :aria-label="t('ai.model')"
                     />
                     <button
                        type="button"
                        class="btn btn-dark input-group-btn"
                        :class="{ loading: loadingModels }"
                        :title="t('ai.refreshModels')"
                        :aria-label="t('ai.refreshModels')"
                        @click="loadModels"
                     >
                        <BaseIcon icon-name="refresh" :size="16" />
                     </button>
                  </div>
               </div>
               <p v-if="modelsError" class="text-small text-error">
                  {{ modelsError }}
               </p>
               <p v-else-if="!loadingModels && !models.length" class="text-small text-warning">
                  {{ t('ai.noModels') }}
               </p>
               <p class="text-small text-muted">
                  {{ t('ai.ollamaInfo') }}
               </p>
            </template>
            <template v-else>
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
                     <p v-if="ignored.length" class="form-input-hint text-warning">
                        {{ t('ai.ignoredArguments', { args: ignored.join(' ') }) }}
                     </p>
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
                  <p
                     v-for="step in presetCommands"
                     :key="step.label"
                     class="mb-1 preset-command"
                  >
                     {{ step.label }} <code>{{ step.command }}</code>
                     <button
                        type="button"
                        class="btn btn-link btn-sm copy-command"
                        :title="t('general.copy')"
                        :aria-label="`${t('general.copy')}: ${step.command}`"
                        @click="copyCommand(step.command)"
                     >
                        <BaseIcon :icon-name="copiedCommand === step.command ? 'check' : 'copy'" :size="16" />
                     </button>
                  </p>
               </div>
               <p v-else class="text-small text-warning">
                  {{ t('ai.customAgentWarning') }}
               </p>
            </template>
            <p class="text-small mb-1">
               <a
                  class="ai-guide-link"
                  :href="guideUrl"
                  @click.prevent="openGuide"
               >
                  <BaseIcon
                     icon-name="book"
                     :size="16"
                     class="mr-1"
                  />{{ t('ai.readGuide') }}
               </a>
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
import { AGENT_PRESETS, agentGuideUrl, ignoredArgs } from 'common/libs/aiAgentPresets';
import { shell } from 'electron';
import { computed, onMounted, onUnmounted, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import Ai from '@/ipc-api/Ai';
import { formatEnv, parseArgs, parseEnv, validateAgent } from '@/libs/ai/agentSettings';
import { copyText } from '@/libs/copyText';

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
const isOllama = computed(() => draft.value.kind === 'ollama');
const guideUrl = computed(() => agentGuideUrl(draft.value));
const openGuide = () => shell.openExternal(guideUrl.value);
/** Extra arguments that would undo the preset's hardening: never passed to the agent */
const ignored = computed(() => ignoredArgs({ ...draft.value, args: parseArgs(argsText.value) }));

/* Install and login commands of a preset, copyable to paste them in a terminal */
const presetCommands = computed(() => preset.value
   ? [
      { label: t('ai.installWith'), command: preset.value.install },
      { label: t('ai.loginWith'), command: preset.value.login }
   ]
   : []);
const copiedCommand = ref('');
let copiedTimer: ReturnType<typeof setTimeout>;
const copyCommand = (command: string) => {
   copyText(command);
   copiedCommand.value = command;
   clearTimeout(copiedTimer);
   copiedTimer = setTimeout(() => (copiedCommand.value = ''), 1500);
};
onUnmounted(() => clearTimeout(copiedTimer));

/* Built-in agent: the models installed on the Ollama server */
const models = ref<string[]>([]);
const loadingModels = ref(false);
const modelsError = ref('');

const loadModels = async () => {
   if (!isOllama.value || !draft.value.endpoint) return;
   loadingModels.value = true;
   modelsError.value = '';
   const { status, response } = await Ai.listModels(draft.value.endpoint);
   loadingModels.value = false;
   if (status === 'success') {
      models.value = response;
      if (!draft.value.model && models.value.length) draft.value.model = models.value[0];
   }
   else {
      models.value = [];
      modelsError.value = String(response);
   }
};

onMounted(loadModels);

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

<style lang="scss" scoped>
.ai-guide-link {
  display: inline-flex;
  align-items: center;
}

.preset-command {
  display: flex;
  align-items: center;
  gap: 0.2rem;

  code {
    user-select: text;
  }

  .copy-command {
    height: auto;
    padding: 0 0.1rem;
    line-height: 1;
  }
}
</style>
