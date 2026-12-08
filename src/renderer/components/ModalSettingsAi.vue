<template>
   <div class="container">
      <div class="columns">
         <div class="column col-12 h6 text-uppercase mb-1">
            {{ t('ai.agents') }}
         </div>
         <p class="column col-12 text-small mb-2">
            {{ t('ai.settingsInfo') }}
         </p>
         <div class="form-horizontal column col-12">
            <div class="form-group">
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
         </div>

         <template v-if="aiEnabled">
            <div class="column col-12">
               <ul v-if="aiAgents.length" class="ai-agents-list">
                  <li
                     v-for="agent in aiAgents"
                     :key="agent.id"
                     class="ai-agent-row"
                     :class="{ 'is-default': agent.id === aiAgentId }"
                  >
                     <div class="ai-agent-main">
                        <label class="form-radio my-0">
                           <input
                              type="radio"
                              name="ai-default-agent"
                              :checked="agent.id === aiAgentId"
                              :disabled="!!presetOf(agent)?.unsafe"
                              :aria-label="t('ai.useAgent', { name: agent.name })"
                              @change="settingsStore.changeAiAgent(agent.id)"
                           >
                           <i class="form-icon" />
                           <span class="text-bold">{{ agent.name }}</span>
                        </label>
                        <span class="ai-agent-kind">{{ presetOf(agent) ? t('ai.presetAgent') : t('ai.customAgent') }}</span>
                        <div class="ai-agent-actions">
                           <button
                              type="button"
                              class="btn btn-link btn-sm"
                              :class="{ loading: testing === agent.id }"
                              :disabled="!!testing || !!presetOf(agent)?.unsafe"
                              @click="test(agent)"
                           >
                              {{ t('ai.test') }}
                           </button>
                           <button
                              type="button"
                              class="btn btn-link btn-sm"
                              @click="edit(agent)"
                           >
                              {{ t('general.edit') }}
                           </button>
                           <button
                              type="button"
                              class="btn btn-link btn-sm"
                              @click="duplicate(agent)"
                           >
                              {{ t('ai.duplicate') }}
                           </button>
                           <button
                              type="button"
                              class="btn btn-link btn-sm"
                              @click="remove(agent)"
                           >
                              {{ t('general.delete') }}
                           </button>
                        </div>
                     </div>
                     <div class="ai-agent-command cut-text" :title="commandLine(agent)">
                        {{ commandLine(agent) }}
                     </div>
                     <p v-if="presetOf(agent)?.unsafe" class="ai-agent-warning text-error">
                        {{ t('ai.unsafeAgent') }}: {{ presetOf(agent).unsafe }}
                     </p>
                     <p v-else-if="!presetOf(agent)" class="ai-agent-warning">
                        <BaseIcon
                           icon-name="alert-triangle"
                           :size="14"
                           class="mr-1"
                        />{{ t('ai.customAgentWarning') }}
                     </p>
                     <p
                        v-if="results[agent.id]"
                        class="ai-agent-result"
                        :class="results[agent.id].ok ? 'text-success' : 'text-error'"
                        role="status"
                     >
                        {{ resultText(results[agent.id]) }}
                     </p>
                  </li>
               </ul>
               <p v-else class="text-small text-muted">
                  {{ t('ai.noAgentInfo') }}
               </p>

               <div class="ai-agent-add">
                  <span class="text-small mr-2 text-nowrap">{{ t('ai.addAgent') }}</span>
                  <BaseSelect
                     v-model="addChoice"
                     class="form-select"
                     :options="addOptions"
                     option-track-by="id"
                     option-label="name"
                     :aria-label="t('ai.addAgent')"
                     :placeholder="t('ai.addAgent')"
                  />
                  <button
                     type="button"
                     class="btn btn-sm ml-2"
                     :disabled="!addChoice"
                     @click="add"
                  >
                     {{ t('general.add') }}
                  </button>
               </div>
            </div>

            <form
               v-if="draft"
               class="form-horizontal column col-12 ai-agent-form"
               @submit.prevent="save"
            >
               <div class="h6 mb-2">
                  {{ isSaved ? t('ai.editAgent', { name: draft.name }) : t('ai.newAgent') }}
               </div>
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
                     <label class="form-label">{{ draft.preset ? t('ai.executablePath') : t('ai.command') }}</label>
                  </div>
                  <div class="col-8 col-sm-12">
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
               <div class="form-group">
                  <div class="col-4 col-sm-12">
                     <label class="form-label">{{ draft.preset ? t('ai.extraArguments') : t('ai.arguments') }}</label>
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
               <div v-if="preset" class="text-small mb-2">
                  <p class="mb-1">
                     {{ t('ai.installWith') }} <code>{{ preset.install }}</code>
                  </p>
                  <p class="mb-1">
                     {{ t('ai.loginWith') }} <code>{{ preset.login }}</code>
                  </p>
               </div>
               <ul v-if="errors.length" class="text-error text-small">
                  <li v-for="error in errors" :key="error">
                     {{ error }}
                  </li>
               </ul>
               <div>
                  <button type="submit" class="btn btn-primary btn-sm mr-2">
                     {{ t('general.save') }}
                  </button>
                  <button
                     type="button"
                     class="btn btn-link btn-sm"
                     @click="draft = null"
                  >
                     {{ t('general.cancel') }}
                  </button>
               </div>
            </form>

            <p class="column col-12 text-small text-muted mt-2">
               {{ t('ai.quotaInfo') }}
            </p>
         </template>
      </div>
   </div>
</template>

<script setup lang="ts">
import { AiAgentConfig, AiErrorCode } from 'common/interfaces/ai';
import { AGENT_PRESETS, launchArgs } from 'common/libs/aiAgentPresets';
import { uidGen } from 'common/libs/uidGen';
import { storeToRefs } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import Ai from '@/ipc-api/Ai';
import { agentFromPreset, duplicateAgent, formatEnv, parseArgs, parseEnv, validateAgent } from '@/libs/ai/agentSettings';
import { useSettingsStore } from '@/stores/settings';

type TestResult = { ok: true; info: { name: string | null; version: string | null; mcpHttp: boolean } } | { ok: false; code: AiErrorCode; message: string };

const { t } = useI18n();
const settingsStore = useSettingsStore();
const { aiEnabled, aiAgents, aiAgentId } = storeToRefs(settingsStore);

const draft = ref<AiAgentConfig | null>(null);
const argsText = ref('');
const envText = ref('');
const errors = ref<string[]>([]);
const addChoice = ref<string | null>(null);
const testing = ref<string | null>(null);
const results = reactive<Record<string, TestResult>>({});

const presetOf = (agent: AiAgentConfig) => AGENT_PRESETS.find(p => p.id === agent.preset);
const preset = computed(() => draft.value ? presetOf(draft.value) : undefined);
const isSaved = computed(() => aiAgents.value.some(a => a.id === draft.value?.id));

/** What gets launched: command and arguments (preset hardening included) */
const commandLine = (agent: AiAgentConfig) => [agent.command, ...launchArgs(agent)].join(' ');

/** Presets not configured yet (alphabetical, none favoured), then a custom agent */
const addOptions = computed(() => [
   ...AGENT_PRESETS
      .filter(p => !aiAgents.value.some(a => a.preset === p.id))
      .map(p => ({ id: p.id, name: p.unsafe ? `${p.name} (${t('ai.notAvailable')})` : p.name, disabled: !!p.unsafe })),
   { id: '__custom', name: t('ai.customAgent') }
]);

const edit = (agent: AiAgentConfig) => {
   draft.value = JSON.parse(JSON.stringify(agent));
   argsText.value = agent.args.join('\n');
   envText.value = formatEnv(agent.env);
   errors.value = [];
};

const store = (agents: AiAgentConfig[]) => {
   settingsStore.saveAiAgents(agents);
   // The first configured agent becomes the default one
   if (!aiAgentId.value && agents.length) settingsStore.changeAiAgent(agents[0].id);
};

const add = () => {
   const choice = addChoice.value;
   addChoice.value = null;
   if (choice === '__custom') {
      edit({ id: uidGen('A'), name: '', command: '', args: [], env: {} });
      return;
   }
   const p = AGENT_PRESETS.find(x => x.id === choice);
   if (!p || p.unsafe) return;
   store([...aiAgents.value, agentFromPreset(p)]);
};

const duplicate = (agent: AiAgentConfig) => {
   const copy = duplicateAgent(agent, aiAgents.value.map(a => a.name));
   store([...aiAgents.value, copy]);
   edit(copy);
};

const remove = (agent: AiAgentConfig) => {
   settingsStore.saveAiAgents(aiAgents.value.filter(a => a.id !== agent.id));
   delete results[agent.id];
   if (draft.value?.id === agent.id) draft.value = null;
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

   const exists = aiAgents.value.some(a => a.id === agent.id);
   store(exists ? aiAgents.value.map(a => a.id === agent.id ? agent : a) : [...aiAgents.value, agent]);
   delete results[agent.id];
   draft.value = null;
};

/** Starts the agent without sending a prompt and reports what it declares */
const test = async (agent: AiAgentConfig) => {
   testing.value = agent.id;
   const { status, response } = await Ai.testAgent(agent);
   results[agent.id] = status === 'success' ? response as TestResult : { ok: false, code: 'agent-protocol', message: String(response) };
   testing.value = null;
};

const resultText = (result: TestResult) => {
   if (result.ok) {
      const who = [result.info.name, result.info.version].filter(Boolean).join(' ');
      return result.info.mcpHttp
         ? t('ai.testOk', { agent: who || t('ai.agentLabel') })
         : t('ai.errMcpHttp');
   }
   return result.code === 'agent-not-found' ? t('ai.errAgentNotFound') : result.message;
};

const toggleEnabled = () => {
   const enabled = !aiEnabled.value;
   settingsStore.changeAiEnabled(enabled);
   if (!enabled) Ai.stopAll();
};
</script>

<style lang="scss">
.ai-agents-list {
  list-style: none;
  margin: 0 0 0.6rem;

  .ai-agent-row {
    margin: 0 0 0.4rem;
    padding: 0.4rem 0.5rem;
    border: var(--border-width) solid var(--border-subtle);
    border-radius: var(--radius);

    &.is-default {
      border-color: var(--primary-color);
    }
  }

  .ai-agent-main {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .ai-agent-kind {
    font-size: 0.6rem;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .ai-agent-actions {
    margin-left: auto;
    display: flex;
  }

  .ai-agent-command {
    font-family: monospace;
    font-size: 0.65rem;
    color: var(--text-muted);
  }

  .ai-agent-warning,
  .ai-agent-result {
    display: flex;
    align-items: center;
    margin: 0.2rem 0 0;
    font-size: 0.65rem;
  }
}

.ai-agent-add {
  display: flex;
  align-items: center;
  max-width: 30rem;

  > span {
    white-space: nowrap;
  }
}

.ai-agent-form {
  margin-top: 0.8rem;
  padding: 0.6rem;
  border: var(--border-width) solid var(--border-subtle);
  border-radius: var(--radius);
}
</style>
