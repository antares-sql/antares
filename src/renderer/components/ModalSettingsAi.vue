<template>
   <div class="container">
      <div class="columns">
         <div class="column col-12 h6 text-uppercase mb-1">
            {{ t('ai.agents') }}
         </div>
         <p class="column col-12 text-small mb-2">
            {{ t('ai.settingsInfo') }}
            <a :href="AI_GUIDE_URL" @click.prevent="shell.openExternal(AI_GUIDE_URL)">{{ t('ai.readGuide') }}</a>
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
                           <BaseIcon
                              :icon-name="agentIcon(agent)"
                              :stroke-width="THIN_STROKE"
                              :size="18"
                           />
                           <span class="text-bold">{{ agent.name }}</span>
                        </label>
                        <span class="ai-agent-kind">{{ agent.kind === 'ollama' ? t('ai.builtinAgent') : presetOf(agent) ? t('ai.presetAgent') : t('ai.customAgent') }}</span>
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
                     <p v-else-if="!presetOf(agent) && agent.kind !== 'ollama'" class="ai-agent-warning">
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
                  >
                     <template #value="{ option }">
                        <span class="ai-agent-option">
                           <BaseIcon
                              :icon-name="option.$data.icon"
                              :stroke-width="THIN_STROKE"
                              :size="16"
                           />
                           <span class="cut-text">{{ option.label }}</span>
                        </span>
                     </template>
                     <template #option="{ option }">
                        <span class="ai-agent-option">
                           <BaseIcon
                              :icon-name="option.$data.icon"
                              :stroke-width="THIN_STROKE"
                              :size="16"
                           />
                           {{ option.label }}
                        </span>
                     </template>
                  </BaseSelect>
                  <button
                     type="button"
                     class="btn btn-primary ml-2"
                     :disabled="!addChoice"
                     @click="add"
                  >
                     <BaseIcon
                        icon-name="plus"
                        :size="16"
                        class="mr-1"
                     />{{ t('general.add') }}
                  </button>
               </div>
            </div>

            <ModalAiAgentEdit
               v-if="editing"
               :agent="editing.agent"
               :is-new="editing.isNew"
               @save="save"
               @close="editing = null"
            />

            <p class="column col-12 text-small text-muted mt-2">
               {{ t('ai.quotaInfo') }}
            </p>

            <div class="form-horizontal column col-12 mt-2">
               <div class="form-group">
                  <div class="col-5 col-sm-12">
                     <label class="form-label">{{ t('ai.saveChats') }}</label>
                  </div>
                  <div class="col-7 col-sm-12 d-flex ai-history-setting">
                     <label class="form-switch d-inline-block" @click.prevent="settingsStore.changeAiSaveChats(!aiSaveChats)">
                        <input type="checkbox" :checked="aiSaveChats">
                        <i class="form-icon" />
                     </label>
                     <button
                        type="button"
                        class="btn btn-dark btn-sm ml-2"
                        :disabled="!aiChat.saved.length"
                        @click="clearChats"
                     >
                        <BaseIcon
                           icon-name="trash"
                           :size="14"
                           class="mr-1"
                        />{{ t('ai.clearChats') }}
                     </button>
                  </div>
               </div>
               <p class="text-small text-muted">
                  {{ t('ai.saveChatsInfo', { count: MAX_SAVED_CHATS }) }}
               </p>
            </div>
         </template>
      </div>
   </div>
</template>

<script setup lang="ts">
import { AiAgentConfig, AiErrorCode } from 'common/interfaces/ai';
import { AGENT_PRESETS, AI_GUIDE_URL, launchArgs } from 'common/libs/aiAgentPresets';
import { uidGen } from 'common/libs/uidGen';
import { shell } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalAiAgentEdit from '@/components/ModalAiAgentEdit.vue';
import Ai from '@/ipc-api/Ai';
import { agentFromPreset, agentIcon, duplicateAgent, newOllamaAgent } from '@/libs/ai/agentSettings';
import { MAX_SAVED_CHATS } from '@/libs/ai/chatHistory';
import { THIN_STROKE } from '@/libs/icons';
import { useAiChatStore } from '@/stores/aiChat';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';

type TestResult = { ok: true; info: { name: string | null; version: string | null; mcpHttp: boolean } } | { ok: false; code: AiErrorCode; message: string };

const { t } = useI18n();
const settingsStore = useSettingsStore();
const { aiEnabled, aiAgents, aiAgentId, aiSaveChats } = storeToRefs(settingsStore);
const aiChat = useAiChatStore();

const clearChats = () => {
   aiChat.clearSaved();
   useNotificationsStore().addNotification({ status: 'success', message: t('ai.chatsCleared') });
};

const addChoice = ref<string | null>(null);
const testing = ref<string | null>(null);
const results = reactive<Record<string, TestResult>>({});

const presetOf = (agent: AiAgentConfig) => AGENT_PRESETS.find(p => p.id === agent.preset);
/** Agent being edited in the modal; `isNew` until it is saved the first time */
const editing = ref<{ agent: AiAgentConfig; isNew: boolean } | null>(null);

/** What gets launched: command and arguments (preset hardening included) */
const commandLine = (agent: AiAgentConfig) => agent.kind === 'ollama'
   ? `${agent.model || '—'} · ${agent.endpoint}`
   : [agent.command, ...launchArgs(agent)].join(' ');

/** Presets not configured yet (alphabetical, none favoured; unsafe ones are not offered), then Ollama and a custom agent */
const addOptions = computed(() => [
   ...AGENT_PRESETS
      .filter(p => !p.unsafe && !aiAgents.value.some(a => a.preset === p.id))
      .map(p => ({ id: p.id, name: p.name, icon: agentIcon({ preset: p.id }) })),
   { id: '__ollama', name: t('ai.ollamaAgent'), icon: agentIcon({ kind: 'ollama' }) },
   { id: '__custom', name: t('ai.customAgent'), icon: agentIcon({}) }
]);

const edit = (agent: AiAgentConfig) => {
   editing.value = { agent, isNew: !aiAgents.value.some(a => a.id === agent.id) };
};

const store = (agents: AiAgentConfig[]) => {
   settingsStore.saveAiAgents(agents);
   // The first configured agent becomes the default one
   if (!aiAgentId.value && agents.length) settingsStore.changeAiAgent(agents[0].id);
};

const add = () => {
   const choice = addChoice.value;
   addChoice.value = null;
   if (choice === '__ollama') {
      edit(newOllamaAgent());
      return;
   }
   if (choice === '__custom') {
      edit({ id: uidGen('A'), name: '', command: '', args: [], env: {} });
      return;
   }
   const p = AGENT_PRESETS.find(x => x.id === choice);
   if (!p || p.unsafe) return;
   store([...aiAgents.value, agentFromPreset(p)]);
};

const duplicate = (agent: AiAgentConfig) => {
   // Saved only from the modal: cancelling leaves no copy behind
   edit(duplicateAgent(agent, aiAgents.value.map(a => a.name)));
};

const remove = (agent: AiAgentConfig) => {
   settingsStore.saveAiAgents(aiAgents.value.filter(a => a.id !== agent.id));
   delete results[agent.id];
};

const save = (agent: AiAgentConfig) => {
   const exists = aiAgents.value.some(a => a.id === agent.id);
   store(exists ? aiAgents.value.map(a => a.id === agent.id ? agent : a) : [...aiAgents.value, agent]);
   delete results[agent.id];
   editing.value = null;
};

/** Starts the agent without sending a prompt and reports what it declares */
const test = async (agent: AiAgentConfig) => {
   testing.value = agent.id;
   const { status, response } = await Ai.testAgent(agent);
   results[agent.id] = status === 'success' ? response as TestResult : { ok: false, code: 'agent-protocol', message: String(response) };
   testing.value = null;
};

const resultText = (result: TestResult) => {
   if (result.ok === true) {
      const who = [result.info.name, result.info.version].filter(Boolean).join(' ');
      return result.info.mcpHttp
         ? t('ai.testOk', { agent: who || t('ai.agentLabel') })
         : t('ai.errMcpHttp');
   }
   if (result.code === 'agent-not-found') return t('ai.errAgentNotFound');
   if (result.code === 'agent-snap') return t('ai.errSnap');
   if (result.code === 'agent-flatpak') return t('ai.errFlatpak');
   return result.message;
};

const toggleEnabled = () => {
   const enabled = !aiEnabled.value;
   settingsStore.changeAiEnabled(enabled);
   if (!enabled) Ai.stopAll();
};
</script>

<style lang="scss">
.ai-history-setting {
  align-items: center;
}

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

  // Logo and name centered on the radio (absolutely positioned, unaffected by the flex layout)
  .ai-agent-main .form-radio {
    display: flex;
    align-items: center;
    gap: 0.3rem;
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
    font-family: var(--editor-font-family);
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

  // A flex box, not inline: an inline box aligned to the middle makes the line taller and pushes the content down
  .ai-agent-option {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    min-width: 0;

    .cut-text {
      min-width: 0;
    }
  }

  > span {
    white-space: nowrap;
  }
}
</style>
