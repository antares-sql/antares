<template>
   <!-- Error of the last run, in place of the results: it stays until the next run and can be copied -->
   <div class="query-error" role="alert">
      <div class="query-error-header">
         <BaseIcon
            class="query-error-icon"
            icon-name="alert-rhombus"
            :size="18"
         />
         <span class="query-error-title">{{ title }}</span>
         <button
            v-if="canLocate"
            type="button"
            class="btn btn-link btn-sm query-error-action query-error-locate"
            @click="emit('locate')"
         >
            <BaseIcon
               class="mr-1"
               icon-name="target"
               :size="16"
            />{{ t('application.showInEditor') }}
         </button>
         <button
            type="button"
            class="btn btn-link btn-sm query-error-action"
            :class="{ 'query-error-locate': !canLocate }"
            @click="copy"
         >
            <BaseIcon
               class="mr-1"
               :icon-name="isCopied ? 'check' : 'copy'"
               :size="16"
            />{{ isCopied ? t('general.copiedToClipboard') : t('general.copy') }}
         </button>
      </div>
      <!-- In a script, the statement that stopped it: the ones before it ran, their results are below -->
      <pre v-if="isScript" class="query-error-statement code-frame-font">{{ statementParts.before }}<mark v-if="statementParts.marked" class="query-error-mark">{{ statementParts.marked }}</mark>{{ statementParts.after }}</pre>
      <pre class="query-error-message code-frame-font">{{ shownMessage }}</pre>
   </div>
</template>

<script setup lang="ts">
import { computed, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { copyText } from '@/libs/copyText';

const props = defineProps({
   message: { type: String, required: true },
   /** Where a script stopped, from 1: given with statementCount and statement */
   statementIndex: { type: Number, default: null },
   statementCount: { type: Number, default: null },
   statement: { type: String, default: null },
   /** Part of the statement where the engine says it failed */
   errorRange: { type: Object as PropType<{ from: number; to: number }>, default: null },
   /** The failed statement can still be found in the editor */
   canLocate: { type: Boolean, default: false }
});

const emit = defineEmits<{ locate: [] }>();

const { t } = useI18n();

const isScript = computed(() => props.statementCount > 1 && !!props.statement);

/** The statement split around the part the error is about, marked in it */
const statementParts = computed(() => {
   const text = props.statement ?? '';
   const range = props.errorRange;
   if (!range || range.from >= range.to) return { before: text, marked: '', after: '' };
   return { before: text.slice(0, range.from), marked: text.slice(range.from, range.to), after: text.slice(range.to) };
});

const title = computed(() => isScript.value
   ? t('application.queryFailedAt', { index: props.statementIndex, count: props.statementCount })
   : t('application.queryFailed'));

// "error: ..." / "Error: ..." repeats the title: the copy keeps it
const shownMessage = computed(() => props.message.replace(/^error:\s*/i, ''));

const isCopied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout>;

const copy = () => {
   copyText(props.message);
   isCopied.value = true;
   clearTimeout(copiedTimer);
   copiedTimer = setTimeout(() => (isCopied.value = false), 1500);
};
</script>

<style lang="scss" scoped>
.query-error {
  margin: 0.6rem;
  padding: 0.5rem 0.6rem 0.6rem;
  border-left: 3px solid $error-color;
  border-radius: var(--radius);
  background: color-mix(in srgb, $error-color 8%, transparent);
}

.query-error-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.query-error-icon {
  color: $error-color;
  flex-shrink: 0;
}

.query-error-title {
  font-weight: 600;
}

.query-error-action {
  display: flex;
  align-items: center;
}

.query-error-locate {
  margin-left: auto;
}

.query-error-statement {
  margin: 0.4rem 0 0;
  padding: 0.3rem 0.5rem;
  border-radius: var(--radius);
  background: color-mix(in srgb, var(--text) 6%, transparent);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  max-height: 6.5em;
  overflow: auto;
}

.query-error-mark {
  padding: 0;
  color: inherit;
  background: color-mix(in srgb, $error-color 25%, transparent);
  text-decoration: underline wavy $error-color;
  text-underline-offset: 3px;
}

.query-error-message {
  margin: 0.4rem 0 0;
  padding: 0;
  background: none;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  max-height: 40vh;
  overflow: auto;
}
</style>
