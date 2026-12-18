<template>
   <aside
      ref="root"
      class="workspace-ai-panel"
      :style="{ width: `${width}px` }"
      :aria-label="t('ai.chat')"
   >
      <div
         class="workspace-ai-panel-resizer"
         role="separator"
         aria-orientation="vertical"
         tabindex="0"
         :aria-label="t('ai.resizePanel')"
         :aria-valuenow="width"
         :aria-valuemin="MIN_WIDTH"
         @mousedown.left.prevent="startResize"
         @keydown="onResizerKeydown"
      />
      <div class="workspace-ai-panel-header" :style="headerHeight ? { height: `${headerHeight}px` } : null">
         <BaseIcon
            icon-name="chat+spark"
            :size="18"
            class="mr-1"
         />
         <span class="workspace-ai-panel-title text-bold mr-2">{{ t('ai.chat') }}</span>
         <BaseSelect
            v-if="agentOptions.length"
            v-model="selectedAgentId"
            class="form-select select-sm workspace-ai-panel-agent"
            :options="agentOptions"
            option-track-by="id"
            option-label="name"
            :disabled="chat.busy"
            :aria-label="t('ai.agent')"
            @change="settingsStore.changeAiAgent(selectedAgentId)"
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
         <div class="workspace-ai-panel-actions">
            <button
               type="button"
               class="btn btn-link btn-sm"
               :title="t('ai.chatHistory')"
               :aria-label="t('ai.chatHistory')"
               :aria-pressed="showHistory"
               @click="showHistory = !showHistory"
            >
               <BaseIcon icon-name="history" :size="16" />
            </button>
            <button
               type="button"
               class="btn btn-link btn-sm"
               :title="t('ai.newChat')"
               :aria-label="t('ai.newChat')"
               :disabled="chat.busy || (!chat.items.length && !showHistory)"
               @click="newChat"
            >
               <BaseIcon icon-name="plus" :size="16" />
            </button>
            <button
               type="button"
               class="btn btn-link btn-sm"
               :title="t('application.settings')"
               :aria-label="t('ai.openSettings')"
               @click="openSettings"
            >
               <BaseIcon icon-name="cog" :size="16" />
            </button>
            <button
               type="button"
               class="btn btn-link btn-sm"
               :title="t('general.close')"
               :aria-label="t('general.close')"
               @click="close"
            >
               <BaseIcon icon-name="x" :size="16" />
            </button>
         </div>
      </div>

      <section
         v-if="showHistory"
         class="workspace-ai-panel-history"
         :aria-label="t('ai.chatHistory')"
      >
         <div class="ai-history-heading">
            {{ t('ai.chatHistory') }}
         </div>
         <ul v-if="savedChats.length" class="ai-history-list">
            <li
               v-for="saved in savedChats"
               :key="saved.id"
               class="ai-history-item"
               :class="{ active: saved.id === currentChatId }"
            >
               <button
                  type="button"
                  class="ai-history-open"
                  :disabled="chat.busy"
                  :aria-current="saved.id === currentChatId || undefined"
                  @click="openChat(saved.id)"
               >
                  <span class="ai-history-title">{{ saved.title || t('ai.untitledChat') }}</span>
                  <span class="ai-history-meta">{{ formatDate(saved.updatedAt) }}<template v-if="saved.agentName"> · {{ saved.agentName }}</template></span>
               </button>
               <button
                  type="button"
                  class="btn btn-link btn-sm ai-history-delete"
                  :title="t('ai.deleteChat')"
                  :aria-label="t('ai.deleteChatNamed', { name: saved.title || t('ai.untitledChat') })"
                  @click="aiChat.deleteSaved(saved.id)"
               >
                  <BaseIcon icon-name="trash" :size="14" />
               </button>
            </li>
         </ul>
         <div v-else class="empty workspace-ai-panel-empty">
            <div class="empty-icon">
               <BaseIcon icon-name="history" :size="48" />
            </div>
            <p class="empty-title h5">
               {{ t('ai.noSavedChats') }}
            </p>
            <p class="empty-subtitle">
               {{ settingsStore.aiSaveChats ? t('ai.noSavedChatsInfo') : t('ai.historyOffInfo') }}
            </p>
         </div>
      </section>

      <div v-else-if="!agent" class="empty workspace-ai-panel-empty">
         <div class="empty-icon">
            <BaseIcon icon-name="chat+spark" :size="48" />
         </div>
         <p class="empty-title h5">
            {{ t('ai.noAgent') }}
         </p>
         <p class="empty-subtitle">
            {{ t('ai.noAgentInfo') }}
         </p>
         <div class="empty-action">
            <button
               type="button"
               class="btn btn-primary btn-sm"
               @click="openSettings"
            >
               {{ t('ai.openSettings') }}
            </button>
         </div>
      </div>

      <div v-else-if="!connectionAllowed" class="empty workspace-ai-panel-empty">
         <div class="empty-icon">
            <BaseIcon icon-name="lock" :size="48" />
         </div>
         <p class="empty-title h5">
            {{ t('ai.connectionOff') }}
         </p>
         <p class="empty-subtitle">
            {{ t('ai.connectionOffInfo') }}
         </p>
      </div>

      <template v-else>
         <div
            ref="list"
            class="workspace-ai-panel-items"
            role="log"
            :aria-busy="chat.busy"
         >
            <div v-if="!chat.items.length" class="empty workspace-ai-panel-empty">
               <div class="empty-icon">
                  <BaseIcon icon-name="chat+spark" :size="48" />
               </div>
               <p class="empty-title h5">
                  {{ t('ai.emptyChat') }}
               </p>
               <p class="empty-subtitle">
                  {{ t('ai.emptyChatHint') }}
               </p>
            </div>
            <WorkspaceAiPanelItem
               v-for="item in chat.items"
               :key="item.id"
               :item="item"
               :dialect="dialect"
               :login-command="loginCommand"
               @open-settings="openSettings"
               @restart="restart"
               @select-tab="selectTab"
               @answer="(id: string, granted: boolean) => aiChat.answerAccess(connection.uid, id, granted)"
            />
            <div v-if="chat.busy" class="ai-typing">
               <span class="loading mr-2" />{{ t('ai.working') }}
            </div>
         </div>

         <form class="workspace-ai-panel-input" @submit.prevent="send">
            <div class="ai-composer">
               <div
                  v-if="activeChips.length || mentions.length"
                  class="ai-chips"
                  :aria-label="t('ai.context')"
                  role="group"
               >
                  <span
                     v-for="chip in activeChips"
                     :key="chip.id"
                     class="ai-chip"
                  >
                     <BaseIcon
                        :icon-name="chip.icon"
                        :size="14"
                        class="mr-1"
                     />
                     <span class="ai-chip-label cut-text" :title="chip.label">{{ chip.label }}</span>
                     <button
                        type="button"
                        class="ai-chip-remove"
                        :title="t('ai.removeContext', { name: chip.label })"
                        :aria-label="t('ai.removeContext', { name: chip.label })"
                        @click="aiChat.toggleChip(connection.uid, chip.id)"
                     >
                        <BaseIcon icon-name="x" :size="12" />
                     </button>
                  </span>
                  <span
                     v-for="mention in mentions"
                     :key="`${mention.kind}:${mention.id}`"
                     class="ai-chip"
                  >
                     <BaseIcon
                        :icon-name="MENTION_ICONS[mention.kind]"
                        :size="14"
                        class="mr-1"
                     />
                     <span class="ai-chip-label cut-text" :title="mention.label ?? mention.id">{{ mention.label ?? mention.id }}</span>
                     <button
                        type="button"
                        class="ai-chip-remove"
                        :title="t('ai.removeContext', { name: mention.label ?? mention.id })"
                        :aria-label="t('ai.removeContext', { name: mention.label ?? mention.id })"
                        @click="aiChat.removeMention(connection.uid, mention.id)"
                     >
                        <BaseIcon icon-name="x" :size="12" />
                     </button>
                  </span>
               </div>
               <div class="ai-input-wrap">
                  <ul
                     v-if="suggest"
                     :id="`ai-suggest-${connection.uid}`"
                     class="ai-suggestions"
                     role="listbox"
                     :aria-label="suggest.kind === 'mention' ? t('ai.mentionTargets') : t('ai.commands')"
                  >
                     <li
                        v-for="(option, i) in suggest.items"
                        :id="`ai-suggest-${connection.uid}-${i}`"
                        :key="option.id"
                        role="option"
                        :aria-selected="i === suggest.index"
                        :class="{ active: i === suggest.index }"
                        @mousedown.prevent="pick(i)"
                     >
                        <BaseIcon
                           :icon-name="option.icon"
                           :size="14"
                           class="mr-1"
                        />
                        <span class="ai-suggestion-label">{{ option.label }}</span>
                        <span
                           v-if="option.detail"
                           class="ai-suggestion-detail"
                           :title="option.detail"
                        >{{ option.detail }}</span>
                     </li>
                  </ul>
                  <textarea
                     ref="input"
                     v-model="text"
                     class="ai-composer-text"
                     rows="1"
                     role="combobox"
                     aria-autocomplete="list"
                     :aria-expanded="!!suggest"
                     :aria-controls="suggest ? `ai-suggest-${connection.uid}` : undefined"
                     :aria-activedescendant="suggest ? `ai-suggest-${connection.uid}-${suggest.index}` : undefined"
                     :aria-label="t('ai.promptLabel')"
                     :placeholder="t('ai.promptPlaceholder')"
                     @input="updateSuggestions"
                     @click="updateSuggestions"
                     @keydown="onInputKeydown"
                     @blur="suggest = null"
                  />
               </div>
               <div class="ai-composer-toolbar">
                  <BaseSelect
                     v-if="modelOptions.length > 1"
                     :model-value="currentModel"
                     class="ai-model-picker"
                     :options="modelOptions"
                     option-track-by="id"
                     option-label="name"
                     :disabled="chat.busy"
                     :aria-label="t('ai.model')"
                     :title="t('ai.modelInfo')"
                     @update:model-value="changeModel"
                  />
                  <button
                     v-if="chat.busy"
                     type="button"
                     class="ai-send ai-send-stop"
                     :title="t('ai.stop')"
                     :aria-label="t('ai.stop')"
                     @click="aiChat.stop(connection.uid)"
                  >
                     <span class="ai-stop-square" aria-hidden="true" />
                  </button>
                  <button
                     v-else
                     type="submit"
                     class="ai-send"
                     :title="t('ai.send')"
                     :aria-label="t('ai.send')"
                     :disabled="!text.trim()"
                  >
                     <BaseIcon icon-name="arrow-up" :size="16" />
                  </button>
               </div>
            </div>
         </form>
      </template>
   </aside>
</template>

<script setup lang="ts">
import { AiContextChipId } from 'common/interfaces/ai';
import { ConnectionParams } from 'common/interfaces/antares';
import { AGENT_PRESETS } from 'common/libs/aiAgentPresets';
import { isTableExcluded, resolveAiPolicy } from 'common/libs/aiPolicy';
import { shell } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onBeforeUnmount, onMounted, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import WorkspaceAiPanelItem from '@/components/WorkspaceAiPanelItem.vue';
import Ai from '@/ipc-api/Ai';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { agentIcon, isAiAllowed } from '@/libs/ai/agentSettings';
import { AiMention, mentionAt, mentionSuggestions, queryTabTitle } from '@/libs/ai/mentions';
import { THIN_STROKE } from '@/libs/icons';
import { getAiPanelWidth } from '@/libs/resizePanels';
import { useAiChatStore } from '@/stores/aiChat';
import { useApplicationStore } from '@/stores/application';
import { useConnectionsStore } from '@/stores/connections';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore } from '@/stores/workspaces';

const MIN_WIDTH = 280;

const props = defineProps({
   connection: { type: Object as PropType<ConnectionParams>, required: true }
});

const { t, locale } = useI18n();
const aiChat = useAiChatStore();
const settingsStore = useSettingsStore();
const { aiAgents, aiAgentId, aiPanelSize } = storeToRefs(settingsStore);
const workspacesStore = useWorkspacesStore();
const connectionsStore = useConnectionsStore();

const root = ref<HTMLElement>(null);
const list = ref<HTMLElement>(null);
const input = ref<HTMLTextAreaElement>(null);
const text = ref('');
const width = ref(aiPanelSize.value);
const selectedAgentId = ref<string | null>(aiAgentId.value);
/** Height of the workspace tab bar next to the panel: the header matches it at every UI font size */
const headerHeight = ref<number | null>(null);
let tabBarObserver: ResizeObserver | null = null;

const workspace = computed(() => workspacesStore.getWorkspace(props.connection.uid));
const chat = computed(() => aiChat.chat(props.connection.uid));
const mentions = computed(() => aiChat.mentionsOf(props.connection.uid));
const agent = computed(() => aiAgents.value.find(a => a.id === aiAgentId.value) ?? null);
/** Configured agents, without the presets Antares refuses to start */
const agentOptions = computed(() => aiAgents.value
   .filter(a => !AGENT_PRESETS.find(p => p.id === a.preset)?.unsafe)
   .map(a => ({ id: a.id, name: a.name, icon: agentIcon(a) })));
const loginCommand = computed(() => AGENT_PRESETS.find(p => p.id === agent.value?.preset)?.login ?? '');
const connectionAllowed = computed(() => isAiAllowed(connectionsStore.getConnectionByUid(props.connection.uid)?.ai));
const dialect = computed(() => workspace.value?.customizations?.sqlDialect as string | undefined);
const schema = computed(() => {
   const name = workspace.value?.breadcrumbs?.schema ?? null;
   return workspacesStore.getAttachedDatabase(props.connection.uid, name) ? null : name;
});
const activeTab = computed(() => workspace.value?.tabs.find(tab => tab.uid === workspace.value.selectedTab));

watch(aiAgentId, id => {
   selectedAgentId.value = id;
});

/* Model choice: the agent's `model` is the one asked for, applied to the session at the next message */
const modelState = computed(() => agent.value ? aiChat.modelsOf(agent.value.id) : null);
const modelOptions = computed(() => modelState.value?.options ?? []);
const currentModel = computed(() => agent.value?.model || modelState.value?.current || null);

const changeModel = (model: string) => {
   if (!agent.value || !model || model === currentModel.value) return;
   settingsStore.saveAiAgents(aiAgents.value.map(a => a.id === agent.value.id ? { ...a, model } : a));
};

/** The built-in agent's models are known without a session: read them from the Ollama server */
const loadOllamaModels = async () => {
   const current = agent.value;
   if (current?.kind !== 'ollama' || !current.endpoint) return;
   const { status, response } = await Ai.listModels(current.endpoint);
   if (status === 'success' && Array.isArray(response))
      aiChat.setModels(current.id, { options: response.map((id: string) => ({ id, name: id })), current: current.model || null });
};
watch(() => agent.value?.id, loadOllamaModels, { immediate: true });

const activeChips = computed(() => {
   const tab = activeTab.value;
   const chips: Record<AiContextChipId, { label: string | null; icon: string }> = {
      schema: { label: schema.value, icon: 'database' },
      tab: { label: tab?.type === 'query' ? queryTabTitle(tab) : null, icon: 'code' }
   };
   // A schema or tab mentioned with @ has its own chip: the automatic one would repeat it
   const mentioned = (id: AiContextChipId) => mentions.value.some(m =>
      id === 'schema' ? m.kind === 'schema' && m.id === schema.value : m.kind === 'tab' && m.id === tab?.uid);
   return aiChat.chipsOf(props.connection.uid)
      .filter(id => chips[id].label && !mentioned(id))
      .map(id => ({ id, ...chips[id] }));
});

/* @table and /command suggestions */

const MENTION_ICONS: Record<AiMention['kind'], string> = { schema: 'database', tab: 'code', table: 'table' };

interface SuggestOption { id: string; label: string; detail: string; icon: string; mention?: AiMention }
const suggest = ref<{ kind: 'mention' | 'command'; start: number; items: SuggestOption[]; index: number } | null>(null);

let loadingSchema = false;

// Tables hidden from the agent can't be mentioned either
const aiPolicy = computed(() => resolveAiPolicy(connectionsStore.getConnectionByUid(props.connection.uid)?.ai));
// The agent doesn't know the attached databases: they belong to connections with a policy of their own
const ownStructure = computed(() => (workspace.value?.structure ?? []).filter(s => !s.attached));
const loadedTables = computed(() => ownStructure.value.flatMap(s =>
   s.tables
      .filter(table => !isTableExcluded(aiPolicy.value, s.name, table.name))
      .map(table => ({ schema: s.name, name: table.name }))));

const updateSuggestions = () => {
   const el = input.value;
   if (!el) return;
   const caret = el.selectionStart;

   const command = mentionAt(text.value, caret, '/');
   if (command && chat.value.commands?.length) {
      const items = chat.value.commands
         .filter(c => c.name.toLowerCase().startsWith(command.query.toLowerCase()))
         .slice(0, 8)
         .map(c => ({ id: c.name, label: `/${c.name}`, detail: c.description, icon: 'terminal' }));
      suggest.value = items.length ? { kind: 'command', start: command.start, items, index: 0 } : null;
      return;
   }

   const mention = mentionAt(text.value, caret, '@');
   if (mention) {
      // Tables of a schema are known once it is loaded: load the current one on the first @
      const current = schema.value;
      if (current && !workspace.value?.loadedSchemas?.has(current) && !loadingSchema) {
         loadingSchema = true;
         workspacesStore.refreshSchema({ uid: props.connection.uid, schema: current }).finally(() => {
            loadingSchema = false;
            updateSuggestions();
         });
      }
      const schemas = ownStructure.value.map(s => s.name);
      // The active tab is in the context already when its chip is on
      const tabInContext = activeChips.value.some(c => c.id === 'tab') ? activeTab.value?.uid : null;
      const tabs = (workspace.value?.tabs ?? [])
         .filter(tab => tab.type === 'query' && tab.uid !== tabInContext)
         .map(tab => ({ uid: tab.uid, title: queryTabTitle(tab) }));
      const items = mentionSuggestions(schemas, loadedTables.value, mention.query, schema.value, tabs)
         .map(m => ({
            id: `${m.kind}:${m.id}`,
            label: m.name,
            detail: m.kind === 'schema' ? t('ai.schema') : m.kind === 'tab' ? t('ai.queryTab') : m.schema,
            icon: MENTION_ICONS[m.kind],
            mention: { kind: m.kind, id: m.id, label: m.label }
         }));
      suggest.value = items.length ? { kind: 'mention', start: mention.start, items, index: 0 } : null;
      return;
   }

   suggest.value = null;
};

const pick = (index: number) => {
   const current = suggest.value;
   if (!current) return;
   const option = current.items[index];
   const caret = input.value.selectionStart;
   if (current.kind === 'mention') {
      // The mention becomes a chip: its text leaves the message
      text.value = text.value.slice(0, current.start) + text.value.slice(caret);
      // The current schema is already in the context when its chip is on
      const inContext = option.mention.kind === 'schema' && activeChips.value.some(c => c.id === 'schema' && c.label === option.mention.id);
      if (!inContext) aiChat.addMention(props.connection.uid, option.mention);
      nextTick(() => input.value.setSelectionRange(current.start, current.start));
   }
   else {
      const inserted = `${option.label} `;
      text.value = inserted + text.value.slice(caret);
      nextTick(() => input.value.setSelectionRange(inserted.length, inserted.length));
   }
   suggest.value = null;
};

const onInputKeydown = (e: KeyboardEvent) => {
   const current = suggest.value;
   if (current) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
         const step = e.key === 'ArrowDown' ? 1 : -1;
         current.index = (current.index + step + current.items.length) % current.items.length;
         e.preventDefault();
         return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
         pick(current.index);
         e.preventDefault();
         return;
      }
      if (e.key === 'Escape') {
         suggest.value = null;
         e.preventDefault();
         e.stopPropagation();
         return;
      }
   }
   if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      send();
   }
   else if (e.key === 'Escape')
      leaveInput();
};

/* chat */

const scrollToEnd = () => nextTick(() => {
   if (list.value) list.value.scrollTop = list.value.scrollHeight;
});

watch(() => chat.value.items.length, scrollToEnd);
watch(() => chat.value.items.at(-1), scrollToEnd, { deep: true });
watch(schema, value => aiChat.noteSchema(props.connection.uid, value), { immediate: true });

const send = () => {
   if (!text.value.trim() || chat.value.busy) return;
   aiChat.send(props.connection.uid, text.value);
   text.value = '';
   suggest.value = null;
};

const newChat = () => {
   showHistory.value = false;
   aiChat.clear(props.connection.uid);
};

/* Saved chats of this connection */
const showHistory = ref(false);
const savedChats = computed(() => aiChat.savedChats(props.connection.uid));
const currentChatId = computed(() => aiChat.currentChatId(props.connection.uid));
const formatDate = (time: number) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
const openChat = (id: string) => {
   aiChat.openSaved(props.connection.uid, id);
   showHistory.value = false;
   scrollToEnd();
};
const selectTab = (tab: string) => workspacesStore.selectTab({ uid: props.connection.uid, tab });
const restart = (errorId: string) => aiChat.restart(props.connection.uid, errorId);
const close = () => settingsStore.changeAiPanelOpen(false);
const openSettings = () => useApplicationStore().showSettingModal('ai');

/** Escape returns to the editor of the active tab */
const leaveInput = () => {
   const editor = document.querySelector<HTMLElement>('.workspace-tabs .workspace-query-tab .cm-content');
   editor?.focus();
};

/** Links of agent messages open in the browser, never inside the app (delegated: links are activated by Enter too) */
const onItemClick = (event: MouseEvent) => {
   const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-external]');
   if (!link) return;
   event.preventDefault();
   shell.openExternal(link.href);
};

const clampWidth = (px: number) => Math.round(Math.min(Math.max(px, MIN_WIDTH), window.innerWidth / 2));

const setWidth = (px: number) => {
   width.value = clampWidth(px);
};

const resize = (e: MouseEvent) => {
   const rtl = document.documentElement.dir === 'rtl';
   setWidth(getAiPanelWidth(e.clientX, root.value.getBoundingClientRect(), rtl));
};

const stopResize = () => {
   window.removeEventListener('mousemove', resize);
   window.removeEventListener('mouseup', stopResize);
   settingsStore.changeAiPanelSize(width.value);
};

const startResize = () => {
   window.addEventListener('mousemove', resize);
   window.addEventListener('mouseup', stopResize);
};

const onResizerKeydown = (e: KeyboardEvent) => {
   const step = e.shiftKey ? 50 : 10;
   // The panel grows toward the start of the line (left in LTR)
   const rtl = document.documentElement.dir === 'rtl';
   if (e.key === 'ArrowLeft') setWidth(width.value + (rtl ? -step : step));
   else if (e.key === 'ArrowRight') setWidth(width.value + (rtl ? step : -step));
   else return;
   e.preventDefault();
   settingsStore.changeAiPanelSize(width.value);
};

onMounted(() => {
   aiChat.subscribe();
   root.value.addEventListener('click', onItemClick);
   const tabBar = root.value.closest('.workspace')?.querySelector<HTMLElement>('.workspace-tab-bar');
   if (tabBar) {
      tabBarObserver = new ResizeObserver(() => {
         headerHeight.value = tabBar.getBoundingClientRect().height || null;
      });
      tabBarObserver.observe(tabBar);
   }
   if (isKeyboardModality()) input.value?.focus();
   scrollToEnd();
});

onBeforeUnmount(() => {
   root.value?.removeEventListener('click', onItemClick);
   tabBarObserver?.disconnect();
   window.removeEventListener('mousemove', resize);
   window.removeEventListener('mouseup', stopResize);
});
</script>

<style lang="scss">
.workspace-ai-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  min-width: 280px;
  height: calc(100vh - #{$excluding-size});
  border-left: var(--border-width) solid var(--border-subtle);
  background: var(--bg-panel);
  color: var(--text);

  .workspace-ai-panel-resizer {
    position: absolute;
    left: -2px;
    top: 0;
    width: 4px;
    height: 100%;
    cursor: ew-resize;
    z-index: 99;
    transition: background 0.2s;

    &:hover,
    &:focus-visible {
      background: var(--primary-color-dark);
    }
  }

  .workspace-ai-panel-header {
    display: flex;
    align-items: center;
    // Same height as the workspace tab bar next to it: set from the bar itself (inline style), this is the fallback
    box-sizing: border-box;
    height: 1.75rem;
    flex: none;
    padding: 0 0.4rem;
    border-bottom: var(--border-width) solid var(--border-subtle);

    .workspace-ai-panel-title {
      white-space: nowrap;
    }

    .workspace-ai-panel-agent {
      min-width: 0;
      max-width: 10rem;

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
    }

    .workspace-ai-panel-actions {
      margin-left: auto;
      display: flex;
    }
  }

  // Pressed header button (history view open): colored icon, no frame
  .workspace-ai-panel-actions .btn.btn-link[aria-pressed="true"] {
    color: var(--primary-color);
  }

  // Spectre frames a focused .btn: after a click it stays on the toggle, so only the keyboard gets it
  :root[data-input-modality="pointer"] & .workspace-ai-panel-actions .btn:focus {
    border-color: transparent;
    box-shadow: none;
  }

  .workspace-ai-panel-history {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0.4rem;
  }

  .ai-history-heading {
    padding: 0 0.3rem 0.3rem;
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .ai-history-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ai-history-item {
    display: flex;
    align-items: center;
    margin: 0 0 0.1rem;
    border-radius: var(--radius);

    &:hover,
    &.active {
      background: var(--bg-hover-strong);
    }

    .ai-history-delete {
      visibility: hidden;
      color: var(--text-muted);
    }

    &:hover .ai-history-delete,
    &:focus-within .ai-history-delete {
      visibility: visible;
    }
  }

  .ai-history-open {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    padding: 0.25rem 0.4rem;
    text-align: left;
    color: var(--text);
    background: none;
    border: none;
    cursor: pointer;

    &:disabled {
      cursor: default;
      opacity: 0.6;
    }
  }

  .ai-history-title {
    overflow: hidden;
    font-size: 0.7rem;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .ai-history-meta {
    font-size: 0.6rem;
    color: var(--text-muted);
  }

  .workspace-ai-panel-empty {
    background: transparent;
    padding: 1.6rem 0.8rem;

    .empty-subtitle {
      color: var(--text-muted);
      font-size: 0.7rem;
    }
  }

  .workspace-ai-panel-items {
    flex: 1 1 auto;
    overflow: auto;
    padding: 0.6rem;
  }

  .ai-typing {
    display: flex;
    align-items: center;
    color: var(--text-muted);
    font-size: 0.7rem;
    padding: 0.2rem 0;

    .loading {
      display: inline-block;
      flex: none;
      width: 0.8rem;
      height: 0.8rem;
    }
  }

  .workspace-ai-panel-input {
    padding: 0.4rem;
  }

  // Chips, text and toolbar in one box (the text field has no frame of its own: the box shows the focus)
  .ai-composer {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.35rem 0.4rem 0.3rem;
    background: var(--input-bg);
    border: var(--border-width) solid var(--border);
    border-radius: calc(var(--radius) * 3);
    transition: border-color 0.15s, box-shadow 0.15s;

    &:focus-within {
      border-color: var(--primary-color);
      box-shadow: 0 0 0 0.1rem color-mix(in srgb, var(--primary-color) 20%, transparent);
    }
  }

  .ai-composer-text {
    display: block;
    width: 100%;
    min-height: 2lh;
    max-height: 10lh;
    padding: 0.1rem 0.15rem;
    field-sizing: content;
    resize: none;
    overflow-y: auto;
    font-size: 0.7rem;
    line-height: 1.4;
    color: var(--text);
    background: transparent;
    border: none;
    outline: none; // the box shows the focus (:focus-within)

    &::placeholder {
      color: var(--text-placeholder);
    }
  }

  .ai-composer-toolbar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.3rem;
    min-height: 1.4rem;
  }

  .ai-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
  }

  .ai-chip {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    padding: 0.15rem 0.1rem 0.15rem 0.3rem;
    font-size: 0.65rem;
    line-height: 1;
    color: var(--text);
    background: var(--bg-raised);
    border: var(--border-width) solid var(--border-subtle);
    border-radius: var(--radius);

    // The font leaves more room above the capitals than below the baseline, so a centered line box shows the
    // letters low next to the icon: trim the box to capitals + baseline, then give back the same room on both
    // sides (descenders stay visible inside cut-text's overflow)
    .ai-chip-label {
      text-box: trim-both cap alphabetic;
      padding: 0.3em 0;
    }

    .ai-chip-remove {
      display: inline-flex;
      align-items: center;
      margin-left: 0.2rem;
      padding: 0.1rem;
      color: var(--text-muted);
      background: none;
      border: none;
      border-radius: calc(var(--radius) / 2);
      cursor: pointer;

      &:hover {
        color: var(--text);
        background: var(--bg-surface);
      }
    }
  }

  .ai-input-wrap {
    position: relative;
  }

  .ai-suggestions {
    position: absolute;
    bottom: 100%;
    left: 0;
    right: 0;
    z-index: 10;
    margin: 0 0 0.2rem;
    padding: 0.2rem 0;
    list-style: none;
    max-height: 12rem;
    overflow: auto;
    font-size: 0.7rem;
    background: var(--bg-raised);
    border: var(--border-width) solid var(--border);
    border-radius: var(--radius);

    li {
      display: flex;
      align-items: center;
      margin: 0;
      padding: 0.15rem 0.4rem;
      cursor: pointer;

      &.active {
        background: var(--primary-color);
        color: var(--primary-color-text);
      }
    }

    // Text centered on the icon as in the chips: line box trimmed to capitals + baseline
    .ai-suggestion-label,
    .ai-suggestion-detail {
      text-box: trim-both cap alphabetic;
      padding-block: 0.3em;
    }

    // The name keeps its width; the description takes what is left and is cut
    .ai-suggestion-label {
      flex: 0 0 auto;
      white-space: nowrap;
    }

    .ai-suggestion-detail {
      flex: 1 1 auto;
      min-width: 0;
      padding-left: 0.6rem;
      text-align: right;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      opacity: 0.7;
    }
  }

  // Model choice as light text with a caret, the way IDE chats show it
  .ai-model-picker {
    position: relative;
    flex: 0 1 auto;
    min-width: 0;
    max-width: 70%;
    margin-right: auto;
    padding: 0.15rem 1.1rem 0.15rem 0.35rem;
    font-size: 0.65rem;
    line-height: 1.2;
    color: var(--text-muted);
    border-radius: var(--radius);
    cursor: pointer;

    &::after {
      content: "";
      position: absolute;
      top: 50%;
      right: 0.4rem;
      width: 0.3rem;
      height: 0.3rem;
      border-right: 1.5px solid currentcolor;
      border-bottom: 1.5px solid currentcolor;
      transform: translateY(-70%) rotate(45deg);
    }

    &:hover,
    &.select--open {
      color: var(--text);
      background: var(--bg-hover-strong);
    }

    &.select--disabled {
      opacity: 0.5;
      cursor: default;
    }

    .select__item-text {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  }

  // Round arrow button; while the agent works it turns into stop
  .ai-send {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    color: var(--primary-color-text);
    background: var(--primary-color);
    border: none;
    border-radius: 50%;
    cursor: pointer;
    transition: opacity 0.15s, background-color 0.15s;

    &:hover:not(:disabled) {
      opacity: 0.85;
    }

    &:disabled {
      color: var(--text-muted);
      background: var(--bg-raised);
      cursor: default;
    }

    &.ai-send-stop {
      color: var(--bg-surface);
      background: var(--text);
    }

    .ai-stop-square {
      width: 0.5rem;
      height: 0.5rem;
      background: currentcolor;
      border-radius: 2px;
    }
  }

  :root[data-reduced-motion] & {
    .ai-typing .loading::after {
      animation: none;
    }
  }
}
</style>
