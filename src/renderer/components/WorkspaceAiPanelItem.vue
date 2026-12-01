<template>
   <div class="ai-item" :class="`ai-item-${item.kind}`">
      <template v-if="item.kind === 'user'">
         <div class="ai-item-author">
            {{ t('ai.you') }}
         </div>
         <div class="ai-item-text">
            {{ item.text }}
         </div>
      </template>

      <template v-else-if="item.kind === 'agent'">
         <div class="ai-item-author">
            {{ t('ai.agentLabel') }}
         </div>
         <!-- eslint-disable-next-line vue/no-v-html -->
         <div class="ai-item-markdown" v-html="html" />
      </template>

      <details v-else-if="item.kind === 'thought'" class="ai-item-thought">
         <summary>{{ t('ai.thinking') }}</summary>
         <div class="ai-item-text">
            {{ item.text }}
         </div>
      </details>

      <details v-else-if="item.kind === 'tool'" class="ai-item-tool">
         <summary>
            <BaseIcon
               :icon-name="toolIcon"
               :size="16"
               class="mr-1"
               :class="`ai-tool-${item.status}`"
            />
            <span>{{ toolLabel }}</span>
            <span class="text-gray ml-1">· {{ statusLabel }}</span>
         </summary>
         <pre v-if="item.output" class="ai-item-output">{{ item.output }}</pre>
      </details>

      <div v-else-if="item.kind === 'plan'" class="ai-item-plan">
         <div class="ai-item-author">
            {{ t('ai.plan') }}
         </div>
         <ul>
            <li
               v-for="(entry, i) in item.entries"
               :key="i"
               :class="`ai-plan-${entry.status}`"
            >
               <BaseIcon
                  :icon-name="entry.status === 'completed' ? 'circle-check' : entry.status === 'in_progress' ? 'hourglass' : 'chevron-right'"
                  :size="14"
                  class="mr-1"
               />
               {{ entry.content }}
            </li>
         </ul>
      </div>

      <div v-else-if="item.kind === 'notice'" class="ai-item-notice text-gray text-small">
         {{ noticeText }}
      </div>

      <div v-else-if="item.kind === 'error'" class="ai-item-error toast toast-error">
         <p class="mb-1">
            {{ errorText }}
         </p>
         <pre v-if="item.message && item.code !== 'ai-disabled'" class="ai-item-output">{{ item.message }}</pre>
         <button
            v-if="item.code === 'agent-not-found' || item.code === 'ai-disabled' || item.code === 'agent-unsafe'"
            type="button"
            class="btn btn-sm"
            @click="emit('open-settings')"
         >
            {{ t('ai.openSettings') }}
         </button>
         <button
            v-if="item.code === 'agent-exited' || item.code === 'agent-init-timeout' || item.code === 'agent-protocol'"
            type="button"
            class="btn btn-sm"
            @click="emit('restart')"
         >
            {{ t('ai.restartSession') }}
         </button>
      </div>
   </div>
</template>

<script setup lang="ts">
import { computed, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { renderAgentMarkdown } from '@/libs/ai/agentMarkdown';
import { AiChatItem } from '@/libs/ai/chatModel';

const props = defineProps({
   item: { type: Object as PropType<AiChatItem>, required: true },
   dialect: { type: String, default: undefined },
   loginCommand: { type: String, default: '' }
});

const emit = defineEmits<{ 'open-settings': []; restart: [] }>();

const { t } = useI18n();

/** Markdown re-rendered at most every 100 ms while the answer streams */
const RENDER_INTERVAL = 100;
const html = ref('');
let timer: ReturnType<typeof setTimeout> | null = null;

const render = () => {
   timer = null;
   if (props.item.kind === 'agent') html.value = renderAgentMarkdown(props.item.text, props.dialect);
};

watch(() => props.item.kind === 'agent' ? [props.item.text, props.item.done] : null, () => {
   if (props.item.kind !== 'agent') return;
   if (props.item.done) {
      if (timer) clearTimeout(timer);
      render();
   }
   else if (!timer)
      timer = setTimeout(render, RENDER_INTERVAL);
}, { immediate: true });

const toolLabel = computed(() => {
   if (props.item.kind !== 'tool') return '';
   const item = props.item;
   // Output of the Antares tools is JSON (refusals are plain text)
   let parsed: { schema?: string; name?: string; total?: number } = {};
   try {
      parsed = JSON.parse(item.output || '{}');
   }
   catch (_) {}

   switch (item.antaresTool) {
      case 'describe_table':
         return parsed.schema && parsed.name ? t('ai.structureRead', { table: `${parsed.schema}.${parsed.name}` }) : item.title;
      case 'search_tables':
         return typeof parsed.total === 'number' ? t('ai.tablesSearched', { count: parsed.total }) : item.title;
      case 'list_schemas':
         return t('ai.schemasListed');
      case 'list_connections':
         return t('ai.connectionsListed');
      default:
         return item.title;
   }
});

const toolIcon = computed(() => {
   if (props.item.kind !== 'tool') return 'tools';
   if (props.item.status === 'failed') return 'circle-x';
   if (props.item.status === 'completed') return props.item.antaresTool ? 'database' : 'circle-check';
   return 'hourglass';
});

const statusLabel = computed(() => {
   if (props.item.kind !== 'tool') return '';
   return {
      pending: t('ai.toolPending'),
      in_progress: t('ai.toolInProgress'),
      completed: t('ai.toolCompleted'),
      failed: t('ai.toolFailed')
   }[props.item.status];
});

const noticeText = computed(() => {
   if (props.item.kind !== 'notice') return '';
   if (props.item.code === 'context-changed') return t('ai.contextChanged', { schema: props.item.text });
   if (props.item.code === 'cancelled') return t('ai.stopped');
   return t('ai.sessionEnded');
});

const errorText = computed(() => {
   if (props.item.kind !== 'error') return '';
   switch (props.item.code) {
      case 'agent-not-found': return t('ai.errAgentNotFound');
      case 'agent-auth-required': return t('ai.errAuthRequired', { command: props.loginCommand || '…' });
      case 'agent-exited': return t('ai.errExited');
      case 'agent-init-timeout': case 'agent-start-timeout': return t('ai.errInitTimeout');
      case 'mcp-http-unsupported': return t('ai.errMcpHttp');
      case 'ai-disabled': return t('ai.errDisabled');
      case 'agent-unsafe': return t('ai.errUnsafe');
      default: return props.item.message;
   }
});
</script>

<style lang="scss">
.ai-item {
  margin-bottom: 0.6rem;
  overflow-wrap: anywhere;

  .ai-item-author {
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
    opacity: 0.7;
    margin-bottom: 0.1rem;
  }

  .ai-item-text {
    white-space: pre-wrap;
  }

  &.ai-item-user {
    padding: 0.3rem 0.5rem;
    border-radius: var(--radius-md, 0.3rem);
    background: var(--bg-color-light-gray);
  }

  .ai-item-markdown {
    p { margin-bottom: 0.4rem; }

    a { text-decoration: underline; }
  }

  .ai-code,
  .ai-item-output {
    max-height: 16rem;
    overflow: auto;
    padding: 0.3rem 0.4rem;
    margin: 0.2rem 0 0.4rem;
    font-size: 0.6rem;
    white-space: pre-wrap;
    background: var(--bg-color-light-gray);
    border-radius: var(--radius-md, 0.3rem);
  }

  summary {
    cursor: pointer;
    display: flex;
    align-items: center;
  }

  .ai-item-plan ul {
    margin: 0;
    list-style: none;

    li { margin: 0; }
  }

  .ai-plan-completed { opacity: 0.7; }
  .ai-tool-failed { color: var(--error-color); }
}
</style>
