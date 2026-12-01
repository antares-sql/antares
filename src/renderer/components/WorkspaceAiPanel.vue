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
      <div class="workspace-ai-panel-header">
         <span class="text-bold">{{ t('ai.chat') }}</span>
         <span v-if="agent" class="text-gray text-small ml-1 text-ellipsis">· {{ agent.name }}</span>
         <div class="workspace-ai-panel-actions">
            <button
               type="button"
               class="btn btn-link btn-sm"
               :title="t('ai.newChat')"
               :aria-label="t('ai.newChat')"
               :disabled="chat.busy"
               @click="newChat"
            >
               <BaseIcon icon-name="plus" :size="16" />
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

      <div v-if="!agent" class="workspace-ai-panel-empty">
         <p class="text-bold">
            {{ t('ai.noAgent') }}
         </p>
         <p class="text-small">
            {{ t('ai.noAgentInfo') }}
         </p>
         <button
            type="button"
            class="btn btn-sm"
            @click="openSettings"
         >
            {{ t('ai.openSettings') }}
         </button>
      </div>

      <div v-else-if="!connectionAllowed" class="workspace-ai-panel-empty">
         <p class="text-bold">
            {{ t('ai.connectionOff') }}
         </p>
         <p class="text-small">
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
            <WorkspaceAiPanelItem
               v-for="item in chat.items"
               :key="item.id"
               :item="item"
               :dialect="dialect"
               :login-command="loginCommand"
               @open-settings="openSettings"
               @restart="restart"
               @select-tab="selectTab"
               @accept="aiChat.acceptSuggestion(connection.uid, $event)"
               @reject="aiChat.rejectSuggestion(connection.uid, $event)"
            />
            <div v-if="chat.busy" class="ai-typing text-gray text-small">
               <span class="loading loading-sm mr-2" />{{ t('ai.toolInProgress') }}
            </div>
         </div>

         <form class="workspace-ai-panel-input" @submit.prevent="send">
            <div
               class="ai-chips"
               :aria-label="t('ai.context')"
               role="group"
            >
               <button
                  v-for="chip in activeChips"
                  :key="chip.id"
                  type="button"
                  class="chip"
                  :aria-label="t('ai.removeContext', { name: chip.label })"
                  :title="t('ai.removeContext', { name: chip.label })"
                  @click="aiChat.toggleChip(connection.uid, chip.id)"
               >
                  {{ chip.label }}
                  <BaseIcon
                     icon-name="x"
                     :size="12"
                     class="ml-1"
                  />
               </button>
            </div>
            <textarea
               ref="input"
               v-model="text"
               class="form-input"
               rows="3"
               :aria-label="t('ai.promptPlaceholder')"
               :placeholder="t('ai.promptPlaceholder')"
               @keydown.enter.exact.prevent="send"
               @keydown.esc="leaveInput"
            />
            <div class="workspace-ai-panel-send">
               <button
                  v-if="chat.busy"
                  type="button"
                  class="btn btn-sm"
                  @click="aiChat.stop(connection.uid)"
               >
                  <BaseIcon
                     icon-name="pause"
                     :size="14"
                     class="mr-1"
                  />{{ t('ai.stop') }}
               </button>
               <button
                  v-else
                  type="submit"
                  class="btn btn-primary btn-sm"
                  :disabled="!text.trim()"
               >
                  <BaseIcon
                     icon-name="arrow-up"
                     :size="14"
                     class="mr-1"
                  />{{ t('ai.send') }}
               </button>
            </div>
         </form>
      </template>
   </aside>
</template>

<script setup lang="ts">
import { AiContextChipId } from 'common/interfaces/ai';
import { ConnectionParams } from 'common/interfaces/antares';
import { AGENT_PRESETS } from 'common/libs/aiAgentPresets';
import { shell } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onBeforeUnmount, onMounted, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import WorkspaceAiPanelItem from '@/components/WorkspaceAiPanelItem.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { isAiAllowed } from '@/libs/ai/agentSettings';
import { useAiChatStore } from '@/stores/aiChat';
import { useApplicationStore } from '@/stores/application';
import { useConnectionsStore } from '@/stores/connections';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore } from '@/stores/workspaces';

const MIN_WIDTH = 280;

const props = defineProps({
   connection: { type: Object as PropType<ConnectionParams>, required: true }
});

const { t } = useI18n();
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

const workspace = computed(() => workspacesStore.getWorkspace(props.connection.uid));
const chat = computed(() => aiChat.chat(props.connection.uid));
const agent = computed(() => aiAgents.value.find(a => a.id === aiAgentId.value) ?? null);
const loginCommand = computed(() => AGENT_PRESETS.find(p => p.id === agent.value?.preset)?.login ?? '');
const connectionAllowed = computed(() => isAiAllowed(connectionsStore.getConnectionByUid(props.connection.uid)?.ai));
const dialect = computed(() => workspace.value?.customizations?.sqlDialect as string | undefined);
const schema = computed(() => workspace.value?.breadcrumbs?.schema ?? null);

const activeChips = computed(() => {
   const labels: Record<AiContextChipId, string | null> = {
      connection: connectionsStore.getConnectionName(props.connection.uid),
      schema: schema.value,
      tab: (() => {
         const tab = workspace.value?.tabs.find(t => t.uid === workspace.value.selectedTab);
         return tab?.type === 'query' ? tab.elementName || 'Query' : null;
      })()
   };
   return aiChat.chipsOf(props.connection.uid)
      .filter(id => labels[id])
      .map(id => ({ id, label: labels[id] }));
});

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
};

const newChat = () => aiChat.clear(props.connection.uid);
const selectTab = (tab: string) => workspacesStore.selectTab({ uid: props.connection.uid, tab });
const restart = () => aiChat.restart(props.connection.uid);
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

const resize = (e: MouseEvent) => setWidth(window.innerWidth - e.clientX);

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
   if (isKeyboardModality()) input.value?.focus();
   scrollToEnd();
});

onBeforeUnmount(() => {
   root.value?.removeEventListener('click', onItemClick);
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
  border-left: 1px solid var(--border-color);
  background: var(--bg-color);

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
    padding: 0.2rem 0.4rem;
    border-bottom: 1px solid var(--border-color);
    min-height: 1.8rem;

    .workspace-ai-panel-actions {
      margin-left: auto;
      display: flex;
    }
  }

  .workspace-ai-panel-empty {
    padding: 0.8rem;
  }

  .workspace-ai-panel-items {
    flex: 1 1 auto;
    overflow: auto;
    padding: 0.5rem;
  }

  .workspace-ai-panel-input {
    padding: 0.4rem;
    border-top: 1px solid var(--border-color);

    textarea {
      resize: vertical;
      min-height: 3rem;
    }
  }

  .ai-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
    margin-bottom: 0.3rem;

    .chip {
      margin: 0;
      border: none;
      cursor: pointer;
    }
  }

  .workspace-ai-panel-send {
    display: flex;
    justify-content: flex-end;
    margin-top: 0.3rem;
  }

  .ai-typing {
    display: flex;
    align-items: center;
  }

  @media (prefers-reduced-motion: reduce) {
    .ai-typing .loading::after {
      animation: none;
    }
  }
}
</style>
