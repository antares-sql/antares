<template>
   <div class="diff-text">
      <div class="diff-text-titles" aria-hidden="true">
         <span
            v-for="side of sides"
            :key="side"
            class="cut-text"
         >{{ t(`database.comparison.${side}`) }}</span>
      </div>
      <div ref="editorRef" class="diff-text-editor" />
   </div>
</template>

<script setup lang="ts">
import { MergeView } from '@codemirror/merge';
import { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { loadLanguage } from '@/libs/editor/languages';
import { baseSetup } from '@/libs/editor/setup';
import { buildEditorTheme, buildFontTheme } from '@/libs/editor/themes';
import { ComparisonSide, diffWithoutNames } from '@/libs/schemaComparison';
import { useSettingsStore } from '@/stores/settings';
import { useThemesStore } from '@/stores/themes';

/** Definitions of an object in the two schemas, side by side with what changes marked. If it's only in one, or it's the same, a single text */
const props = defineProps({
   source: { type: String as PropType<string | null>, default: null },
   target: { type: String as PropType<string | null>, default: null },
   /** Names of the two schemas: in the definitions they are not a difference */
   schemas: { type: Object as PropType<Record<ComparisonSide, string>>, required: true },
   mode: { type: String, default: 'sql' }
});
const { t } = useI18n();
const { editorTheme } = storeToRefs(useThemesStore());
const { editorFontSize } = storeToRefs(useSettingsStore());

const sides = computed<ComparisonSide[]>(() => {
   if (props.source === null) return ['target'];
   return props.target === null || props.source === props.target ? ['source'] : ['source', 'target'];
});

const editorRef = ref<HTMLDivElement>(null);
// Not reactive: a Vue proxy around the views breaks CodeMirror
let view: MergeView | EditorView = null;

const destroy = () => {
   view?.destroy();
   view = null;
};

// Read-only, so there is nothing to keep: anything that changes makes it again
watch([() => props.source, () => props.target, () => props.mode, editorTheme, editorFontSize, editorRef], async (_, __, onCleanup) => {
   let isStale = false;
   onCleanup(() => {
      isStale = true;
   });
   const language = await loadLanguage(props.mode);
   if (isStale || !editorRef.value) return;
   destroy();

   const extensions = (side: ComparisonSide): Extension => [
      baseSetup({ gutter: false, label: t(`database.comparison.${side}`) }),
      language,
      buildEditorTheme(editorTheme.value),
      buildFontTheme(editorFontSize.value),
      EditorView.lineWrapping,
      EditorState.readOnly.of(true),
      EditorState.phrases.of({ '$ unchanged lines': t('database.comparison.unchangedLines') })
   ];
   const parent = editorRef.value;
   if (sides.value.length === 1) {
      const [side] = sides.value;
      view = new EditorView({ parent, state: EditorState.create({ doc: props[side], extensions: extensions(side) }) });
   }
   else {
      view = new MergeView({
         parent,
         a: { doc: props.source, extensions: extensions('source') },
         b: { doc: props.target, extensions: extensions('target') },
         collapseUnchanged: { margin: 3, minSize: 6 },
         diffConfig: { override: (a, b) => diffWithoutNames(a, b, [props.schemas.source, props.schemas.target]) }
      });
   }
}, { immediate: true, flush: 'post' });

onBeforeUnmount(destroy);
</script>

<style lang="scss">
.diff-detail > .diff-text {
  display: flex;
  flex-direction: column;
  flex: 1 0 12rem;
  min-height: 0;
}

.diff-text-titles {
  display: flex;
  font-size: 0.7rem;
  color: var(--text-muted);

  > span {
    flex: 1 1 0;
    min-width: 0;
  }
}

.diff-text-editor {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border: var(--border-width) solid var(--border-subtle);
  border-radius: var(--radius);

  .cm-mergeView {
    height: 100%;
  }

  // Same colors as the icons: green what is only in the source, red what is only in the destination
  .cm-editor.cm-merge-a {
    --diff-color: var(--success);
  }

  .cm-editor.cm-merge-b {
    --diff-color: var(--error);
  }

  .cm-editor .cm-changedLine {
    background: color-mix(in srgb, var(--diff-color) 12%, transparent);
  }

  .cm-editor .cm-changedText {
    background: color-mix(in srgb, var(--diff-color) 30%, transparent);
  }

  .cm-editor .cm-changedLineGutter {
    background: var(--diff-color);
  }

  .cm-editor .cm-collapsedLines {
    background: var(--bg-hover-strong);
    color: inherit;
  }
}
</style>
