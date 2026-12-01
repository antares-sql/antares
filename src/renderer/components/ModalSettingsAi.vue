<template>
   <div class="container">
      <form class="form-horizontal columns" @submit.prevent="save">
         <div class="column col-12 h6 text-uppercase mb-1">
            {{ t('ai.agents') }}
         </div>
         <p class="column col-12 text-small mb-2">
            {{ t('ai.settingsInfo') }}
         </p>
         <div class="form-group column col-12">
            <div class="col-5 col-sm-12">
               <label class="form-label">{{ t('ai.enable') }}</label>
            </div>
            <div class="col-3 col-sm-12">
               <label class="form-switch d-inline-block" @click.prevent="toggleEnabled">
                  <input type="checkbox" :checked="aiEnabled">
                  <i class="form-icon" />
               </label>
            </div>
         </div>

         <template v-if="aiEnabled">
            <div class="form-group column col-12">
               <div class="col-5 col-sm-12">
                  <label class="form-label">{{ t('ai.agent') }}</label>
               </div>
               <div class="col-4 col-sm-12">
                  <BaseSelect
                     v-model="selectedId"
                     class="form-select"
                     :options="agentOptions"
                     option-track-by="id"
                     option-label="name"
                     :placeholder="t('ai.chooseAgent')"
                     @change="selectAgent(selectedId)"
                  />
               </div>
               <div class="col-3 col-sm-12 pl-2">
                  <button
                     type="button"
                     class="btn btn-link btn-sm"
                     @click="addCustom"
                  >
                     {{ t('ai.addCustomAgent') }}
                  </button>
               </div>
            </div>

            <template v-if="draft">
               <div v-if="!draft.preset" class="form-group column col-12">
                  <div class="col-5 col-sm-12">
                     <label class="form-label">{{ t('general.name') }}</label>
                  </div>
                  <div class="col-5 col-sm-12">
                     <input
                        v-model="draft.name"
                        class="form-input"
                        type="text"
                     >
                  </div>
               </div>
               <div class="form-group column col-12">
                  <div class="col-5 col-sm-12">
                     <label class="form-label">{{ draft.preset ? t('ai.executablePath') : t('ai.command') }}</label>
                  </div>
                  <div class="col-5 col-sm-12">
                     <input
                        v-model="draft.command"
                        class="form-input"
                        type="text"
                        :placeholder="preset?.command"
                        spellcheck="false"
                     >
                     <p v-if="draft.preset" class="form-input-hint">
                        {{ t('ai.executablePathHint') }}
                     </p>
                  </div>
               </div>
               <div class="form-group column col-12">
                  <div class="col-5 col-sm-12">
                     <label class="form-label">{{ draft.preset ? t('ai.extraArguments') : t('ai.arguments') }}</label>
                  </div>
                  <div class="col-5 col-sm-12">
                     <textarea
                        v-model="argsText"
                        class="form-input"
                        rows="2"
                        spellcheck="false"
                        :placeholder="t('ai.onePerLine')"
                     />
                  </div>
               </div>
               <div class="form-group column col-12">
                  <div class="col-5 col-sm-12">
                     <label class="form-label">{{ t('ai.environment') }}</label>
                  </div>
                  <div class="col-5 col-sm-12">
                     <textarea
                        v-model="envText"
                        class="form-input"
                        rows="2"
                        spellcheck="false"
                        placeholder="KEY=value"
                     />
                  </div>
               </div>

               <div v-if="preset" class="column col-12 mb-2">
                  <p v-if="preset.unsafe" class="text-error text-small mb-1">
                     {{ t('ai.unsafeAgent') }}: {{ preset.unsafe }}
                  </p>
                  <p class="text-small mb-1">
                     {{ t('ai.installWith') }} <code>{{ preset.install }}</code>
                  </p>
                  <p class="text-small mb-1">
                     {{ t('ai.loginWith') }} <code>{{ preset.login }}</code>
                  </p>
               </div>

               <ul v-if="errors.length" class="column col-12 text-error text-small">
                  <li v-for="error in errors" :key="error">
                     {{ error }}
                  </li>
               </ul>

               <div class="column col-12 mb-2">
                  <button type="submit" class="btn btn-primary btn-sm mr-2">
                     {{ t('general.save') }}
                  </button>
                  <button
                     v-if="!draft.preset && isSaved"
                     type="button"
                     class="btn btn-link btn-sm"
                     @click="remove"
                  >
                     {{ t('general.delete') }}
                  </button>
                  <span
                     v-if="saved"
                     class="text-success text-small ml-2"
                     role="status"
                  >{{ t('ai.saved') }}</span>
               </div>
            </template>

            <p class="column col-12 text-small text-gray">
               {{ t('ai.quotaInfo') }}
            </p>
         </template>
      </form>
   </div>
</template>

<script setup lang="ts">
import { AiAgentConfig } from 'common/interfaces/ai';
import { AGENT_PRESETS } from 'common/libs/aiAgentPresets';
import { uidGen } from 'common/libs/uidGen';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseSelect from '@/components/BaseSelect.vue';
import Ai from '@/ipc-api/Ai';
import { agentFromPreset, formatEnv, parseArgs, parseEnv, validateAgent } from '@/libs/ai/agentSettings';
import { useSettingsStore } from '@/stores/settings';

const { t } = useI18n();
const settingsStore = useSettingsStore();
const { aiEnabled, aiAgents, aiAgentId } = storeToRefs(settingsStore);

const selectedId = ref<string | null>(aiAgentId.value);
const draft = ref<AiAgentConfig | null>(null);
const argsText = ref('');
const envText = ref('');
const errors = ref<string[]>([]);
const saved = ref(false);

/** Presets first (alphabetical, none preselected), then the custom agents */
const agentOptions = computed(() => [
   ...AGENT_PRESETS.map(p => ({ id: p.id, name: p.name })),
   ...aiAgents.value.filter(a => !a.preset).map(a => ({ id: a.id, name: a.name }))
]);

const preset = computed(() => AGENT_PRESETS.find(p => p.id === draft.value?.preset));
const isSaved = computed(() => aiAgents.value.some(a => a.id === draft.value?.id));

const edit = (agent: AiAgentConfig) => {
   draft.value = JSON.parse(JSON.stringify(agent));
   argsText.value = agent.args.join('\n');
   envText.value = formatEnv(agent.env);
   errors.value = [];
   saved.value = false;
};

const upsert = (agent: AiAgentConfig) => {
   const others = aiAgents.value.filter(a => a.id !== agent.id);
   settingsStore.saveAiAgents([...others, agent]);
};

const selectAgent = (id: string | null) => {
   if (!id) return;
   const existing = aiAgents.value.find(a => a.id === id);
   const fromPreset = AGENT_PRESETS.find(p => p.id === id);
   const agent = existing ?? (fromPreset ? agentFromPreset(fromPreset) : null);
   if (!agent) return;
   if (!existing) upsert(agent);
   settingsStore.changeAiAgent(agent.id);
   edit(agent);
};

const addCustom = () => {
   selectedId.value = null;
   edit({ id: uidGen('A'), name: '', command: '', args: [], env: {} });
};

const save = () => {
   if (!draft.value) return;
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

   upsert(agent);
   settingsStore.changeAiAgent(agent.id);
   selectedId.value = agent.id;
   edit(agent);
   saved.value = true;
};

const remove = () => {
   if (!draft.value) return;
   settingsStore.saveAiAgents(aiAgents.value.filter(a => a.id !== draft.value.id));
   draft.value = null;
   selectedId.value = null;
};

const toggleEnabled = () => {
   const enabled = !aiEnabled.value;
   settingsStore.changeAiEnabled(enabled);
   if (!enabled) Ai.stopAll();
};

if (aiAgentId.value) {
   const current = aiAgents.value.find(a => a.id === aiAgentId.value);
   if (current) edit(current);
}
</script>
