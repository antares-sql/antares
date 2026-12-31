<template>
   <div class="code-frame code-frame-font code-preview" :class="{ 'with-gutter': lineNumbers }">
      <div
         v-for="(line, i) in lines"
         :key="i"
         class="code-preview-line"
      >
         <span
            v-if="lineNumbers"
            class="code-preview-number"
            aria-hidden="true"
         >{{ i + 1 }}</span>
         <span class="code-preview-code" v-html="line || '<br>'" />
      </div>
   </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { highlightSql } from '@/libs/editor/sql/highlightSql';

const props = defineProps({
   /** SQL to show */
   code: { type: String, default: '' },
   /** SQL dialect of the connection, to tokenize as its code editor does */
   dialect: { type: String, default: undefined },
   lineNumbers: { type: Boolean, default: true }
});

/** Highlighted lines (highlightSql breaks lines with "\n" outside its spans) */
const lines = computed(() => highlightSql(props.code.replace(/\s+$/, ''), props.dialect).split('\n'));
</script>

<style lang="scss" scoped>
// SQL shown as in the code editor: its colors and font, a gutter with the line numbers.
// Left-to-right in every language, as the editor
/*! rtl:begin:ignore */
.code-preview {
  --gutter-width: 2.4em;
  overflow: auto;
  padding: 0.3rem 0;
  direction: ltr;
  text-align: left;

  // The gutter color runs over the padding too
  &.with-gutter {
    background: linear-gradient(
      to right,
      var(--syntax-gutter-background, transparent) var(--gutter-width),
      var(--syntax-background, var(--bg-surface)) var(--gutter-width)
    );
  }
}

.code-preview-line {
  display: flex;
}

.code-preview-number {
  flex-shrink: 0;
  box-sizing: border-box;
  width: var(--gutter-width);
  padding: 0 0.5em 0 0.2em;
  text-align: right;
  color: var(--syntax-gutter-foreground, var(--text-muted));
  user-select: none;
}

// The code can be selected and copied (the app disables text selection globally); line numbers can't
.code-preview-code {
  flex: 1;
  min-width: 0;
  padding: 0 0.6em;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}
/*! rtl:end:ignore */
</style>
