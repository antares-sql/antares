<template>
   <!-- Error of the last run, in place of the results: it stays until the next run and can be copied -->
   <div class="query-error" role="alert">
      <div class="query-error-header">
         <BaseIcon
            class="query-error-icon"
            icon-name="alert-rhombus"
            :size="18"
         />
         <span class="query-error-title">{{ t('application.queryFailed') }}</span>
         <button
            type="button"
            class="btn btn-link btn-sm query-error-copy"
            @click="copy"
         >
            <BaseIcon
               class="mr-1"
               :icon-name="isCopied ? 'check' : 'copy'"
               :size="16"
            />{{ isCopied ? t('general.copiedToClipboard') : t('general.copy') }}
         </button>
      </div>
      <pre class="query-error-message code-frame-font">{{ shownMessage }}</pre>
   </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { copyText } from '@/libs/copyText';

const props = defineProps({
   message: { type: String, required: true }
});

const { t } = useI18n();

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

.query-error-copy {
  margin-left: auto;
  display: flex;
  align-items: center;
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
