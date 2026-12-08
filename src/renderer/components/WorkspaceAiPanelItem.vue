<template>
   <div class="ai-item" :class="`ai-item-${item.kind}`">
      <template v-if="item.kind === 'user'">
         <span class="text-assistive">{{ t('ai.you') }}: </span>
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
            <span class="cut-text" :title="item.title">{{ toolLabel }}</span>
            <span class="ai-item-status">{{ statusLabel }}</span>
         </summary>
         <pre v-if="item.output" class="ai-item-output">{{ item.output }}</pre>
      </details>
      <p v-if="item.kind === 'tool' && isRefusal" class="ai-item-refusal">
         {{ item.output }}
      </p>
      <button
         v-if="item.kind === 'tool' && toolTabId"
         type="button"
         class="btn btn-sm btn-link ai-item-goto"
         @click="emit('select-tab', toolTabId)"
      >
         {{ item.antaresTool === 'propose_change' ? t('ai.review') : t('ai.goToTab') }}
      </button>

      <div v-else-if="item.kind === 'suggestion'" class="ai-item-suggestion">
         <div class="ai-item-author">
            {{ t('ai.suggestedEdit') }}
         </div>
         <p v-if="item.reason" class="mb-1">
            {{ item.reason }}
         </p>
         <pre
            v-if="diff"
            class="ai-code ai-diff"
            :aria-label="t('ai.diff')"
         ><span
            v-for="(line, i) in diff"
            :key="i"
            :class="`ai-diff-${line.type}`"
         >{{ line.type === 'add' ? '+ ' : line.type === 'del' ? '- ' : '  ' }}{{ line.text }}
</span></pre>
         <!-- eslint-disable-next-line vue/no-v-html -->
         <pre v-else class="ai-code"><code v-html="suggestionHtml" /></pre>
         <div v-if="item.status === 'open'">
            <button
               type="button"
               class="btn btn-primary btn-sm mr-1"
               @click="emit('accept', item.id)"
            >
               {{ t('ai.apply') }}
            </button>
            <button
               type="button"
               class="btn btn-sm"
               @click="emit('reject', item.id)"
            >
               {{ t('ai.dismiss') }}
            </button>
         </div>
         <p v-else class="text-gray text-small">
            {{ item.status === 'accepted' ? t('ai.applied') : t('ai.dismissed') }}
         </p>
      </div>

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
import { lineDiff } from '@/libs/ai/lineDiff';
import { highlightSql } from '@/libs/editor/sql/highlightSql';

const props = defineProps({
   item: { type: Object as PropType<AiChatItem>, required: true },
   dialect: { type: String, default: undefined },
   loginCommand: { type: String, default: '' },
   /** Current SQL of a tab (diff of suggested edits) */
   tabContent: { type: Function as PropType<(tabUid: string) => string | null>, default: (): null => null }
});

const emit = defineEmits<{ 'open-settings': []; restart: []; 'select-tab': [tabUid: string]; accept: [itemId: string]; reject: [itemId: string] }>();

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
         return parsed.schema && parsed.name ? t('ai.structureRead', { table: `${parsed.schema}.${parsed.name}` }) : item.antaresTool;
      case 'search_tables':
         return typeof parsed.total === 'number' ? t('ai.tablesSearched', { count: parsed.total }) : item.antaresTool;
      case 'list_schemas':
         return t('ai.schemasListed');
      case 'list_connections':
         return t('ai.connectionsListed');
      case 'open_query_tab':
      case 'write_to_tab':
         return t('ai.sqlWrittenInTab');
      case 'propose_change':
         return t('ai.changeProposed');
      case 'suggest_edit':
         return t('ai.editSuggested');
      case 'get_tab_result':
         return t('ai.runResultRead');
      default:
         return item.antaresTool ?? item.title;
   }
});

/** Tab written by a tab tool (its JSON output has a tabId) */
const toolTabId = computed(() => {
   if (props.item.kind !== 'tool' || props.item.status !== 'completed') return null;
   if (!['open_query_tab', 'write_to_tab', 'propose_change'].includes(props.item.antaresTool)) return null;
   try {
      return (JSON.parse(props.item.output) as { tabId?: string }).tabId ?? null;
   }
   catch (_) {
      return null;
   }
});

/** Antares tools answer JSON; a plain text answer is a refusal (policy, limits, missing table...) */
const isRefusal = computed(() => {
   if (props.item.kind !== 'tool' || !props.item.antaresTool || props.item.status !== 'completed' || !props.item.output) return false;
   try {
      JSON.parse(props.item.output);
      return false;
   }
   catch (_) {
      return true;
   }
});

/** Suggested edit against the tab's current SQL (only while it can still be applied) */
const diff = computed(() => {
   if (props.item.kind !== 'suggestion' || props.item.status !== 'open') return null;
   const current = props.tabContent(props.item.tabUid);
   return current === null ? null : lineDiff(current, props.item.sql);
});

const suggestionHtml = computed(() => props.item.kind === 'suggestion' ? highlightSql(props.item.sql, props.dialect) : '');

const toolIcon = computed(() => {
   if (props.item.kind !== 'tool') return 'tools';
   if (props.item.status === 'failed' || isRefusal.value) return 'circle-x';
   if (props.item.status === 'completed') return props.item.antaresTool ? 'database' : 'circle-check';
   return 'hourglass';
});

const statusLabel = computed(() => {
   if (props.item.kind !== 'tool') return '';
   if (isRefusal.value) return t('ai.toolRefused');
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
  font-size: 0.7rem;

  .ai-item-author {
    font-size: 0.6rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--text-muted);
    margin-bottom: 0.1rem;
  }

  .ai-item-text {
    white-space: pre-wrap;
  }

  &.ai-item-user {
    margin-left: 15%;
    padding: 0.3rem 0.5rem;
    border-radius: var(--radius);
    background: var(--bg-raised);
  }

  &.ai-item-tool,
  &.ai-item-thought {
    margin-bottom: 0.2rem;
  }

  &.ai-item-tool summary,
  &.ai-item-thought summary {
    color: var(--text-muted);
  }

  .ai-item-status {
    margin-left: auto;
    padding-left: 0.4rem;
    white-space: nowrap;
    color: var(--text-muted);
  }

  .ai-item-refusal {
    margin: 0.1rem 0 0.4rem 1.2rem;
    color: var(--text-muted);
    font-style: italic;
  }

  .ai-item-markdown {
    p { margin-bottom: 0.4rem; }

    a { text-decoration: underline; }

    code { font-size: 0.65rem; }
  }

  .ai-code,
  .ai-item-output {
    max-height: 16rem;
    overflow: auto;
    padding: 0.3rem 0.4rem;
    margin: 0.2rem 0 0.4rem;
    font-size: 0.65rem;
    white-space: pre-wrap;
    background: var(--bg-raised);
    border: var(--border-width) solid var(--border-subtle);
    border-radius: var(--radius);
  }

  .ai-diff span {
    display: block;
  }

  .ai-diff-add {
    background: color-mix(in srgb, var(--success) 18%, transparent);
  }

  .ai-diff-del {
    background: color-mix(in srgb, var(--error) 18%, transparent);
  }

  summary {
    cursor: pointer;
    display: flex;
    align-items: center;
    min-width: 0;
  }

  .ai-item-plan ul {
    margin: 0;
    list-style: none;

    li { margin: 0; }
  }

  .ai-plan-completed { color: var(--text-muted); }
  .ai-tool-failed,
  .ai-tool-refused { color: var(--error); }

  .ai-item-goto {
    margin: 0 0 0.3rem 1rem;
    padding: 0;
    height: auto;
  }

  &.ai-item-suggestion,
  &.ai-item-plan {
    padding: 0.4rem 0.5rem;
    border: var(--border-width) solid var(--border-subtle);
    border-radius: var(--radius);
  }
}
</style>
