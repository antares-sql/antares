<template>
   <div class="editor-wrapper">
      <div
         ref="editorEl"
         class="editor"
         :class="[editorClasses, { 'editor-bordered': bordered }]"
         :style="{height: `${height}px`}"
      />
      <Teleport v-if="hasActions" :to="actionsEl">
         <button
            v-if="formattable"
            type="button"
            class="cm-editor-action"
            :disabled="!props.modelValue || props.readOnly"
            :title="t('general.format')"
            :aria-label="t('general.format')"
            @click="format()"
         >
            <BaseIcon icon-name="brush" :size="18" />
         </button>
         <slot name="actions" />
      </Teleport>
   </div>
</template>

<script setup lang="ts">
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, onMounted, Prop, Ref, ref, useSlots, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import Tables from '@/ipc-api/Tables';
import { breakpoints } from '@/libs/editor/breakpoints';
import { changedLines, setOriginal } from '@/libs/editor/changedLines';
import { editorActions, formatAction } from '@/libs/editor/editorActions';
import { flashLines as flashEditorLines, flashLinesExtension } from '@/libs/editor/flashLines';
import { indentationExtension } from '@/libs/editor/indentation';
import { autoCloseBracketsExtension, baseSetup } from '@/libs/editor/setup';
import { sqlCompletion, SqlCompletionProvider, SqlEntity } from '@/libs/editor/sql/completion';
import { getSqlDialect } from '@/libs/editor/sql/dialects';
import { formatQuery } from '@/libs/editor/sql/formatSql';
import { buildEditorTheme, buildFontTheme } from '@/libs/editor/themes';
import { EditorApi } from '@/libs/editorApi';
import { useSettingsStore } from '@/stores/settings';
import { useThemesStore } from '@/stores/themes';
import { useWorkspacesStore, Workspace } from '@/stores/workspaces';

const settingsStore = useSettingsStore();
const { ensureSchemaLoaded } = useWorkspacesStore();

const { editorTheme } = storeToRefs(useThemesStore());

const {
   editorFontSize,
   autoComplete,
   lineWrap,
   formatKeywordCase,
   editorIndentation,
   autoCloseBrackets
} = storeToRefs(settingsStore);

const props = defineProps({
   modelValue: String,
   /** Saved text: the lines that differ from it are marked. Null if there is none yet, not passed where there never is */
   original: { type: String, default: undefined },
   workspace: Object as Prop<Workspace>,
   schema: { type: String, default: '' },
   autoFocus: { type: Boolean, default: false },
   readOnly: { type: Boolean, default: false },
   height: { type: Number, default: 200 },
   editorClasses: { type: String, default: '' },
   /** Shows the "format" action in the editor and in its context menu */
   formattable: { type: Boolean, default: false },
   /** Thin top border, to tell the editor apart from a background of the same color */
   bordered: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue']);

const { t } = useI18n();

const slots = useSlots();
const hasActions = computed(() => props.formattable || !!slots.actions);

/** Host of the actions (format + `actions` slot): CodeMirror places it as a top panel, stacked with the search widget */
const actionsEl = document.createElement('div');
actionsEl.className = 'cm-editor-actions';

const editorEl: Ref<HTMLDivElement> = ref(null);
// Not reactive: a Vue proxy around the view breaks CodeMirror
let view: EditorView = null;

const theme = new Compartment();
const fontSize = new Compartment();
const wrap = new Compartment();
const indent = new Compartment();
const brackets = new Compartment();
const readOnly = new Compartment();
const completion = new Compartment();

const dialectDefinition = computed(() => getSqlDialect(props.workspace?.customizations?.sqlDialect ?? 'sql'));

const schemaStructure = computed(() => props.workspace
   ? props.workspace.structure.filter(schema => schema.name === props.schema)
   : []);

/** More routines can have the same name: once is enough */
const routineNames = (routines: { name: string }[]) => new Set(routines.map(({ name }) => name));

const entities = computed<SqlEntity[]>(() => {
   const list: SqlEntity[] = [];
   for (const schema of schemaStructure.value) {
      for (const table of schema.tables)
         list.push({ name: table.name, type: (table.type || 'table') as SqlEntity['type'] });
      for (const trigger of schema.triggers)
         list.push({ name: trigger.name, type: 'trigger' });
      for (const name of routineNames(schema.procedures))
         list.push({ name: `${name}()`, type: 'routine' });
      for (const name of routineNames(schema.functions))
         list.push({ name: `${name}()`, type: 'function' });
      for (const scheduler of schema.schedulers)
         list.push({ name: scheduler.name, type: 'scheduler' });
   }
   return list;
});

/** What can follow `schema.` in a query: tables, views and routines (triggers and events are not referenced) */
const schemaElements = (schema: Workspace['structure'][number]): SqlEntity[] => [
   ...schema.tables.map(table => ({ name: table.name, type: (table.type || 'table') as SqlEntity['type'] })),
   ...[...routineNames(schema.procedures)].map(name => ({ name: `${name}()`, type: 'routine' as const })),
   ...[...routineNames(schema.functions)].map(name => ({ name: `${name}()`, type: 'function' as const }))
];

const tableNames = computed(() => new Set(schemaStructure.value.flatMap(schema => schema.tables.map(table => table.name as string))));

/** Columns per table of the current schema, until the structure or the schema change */
let columnsCache = new Map<string, Promise<string[]>>();

watch(() => [props.schema, props.workspace?.structure], () => {
   columnsCache = new Map();
});

const fetchColumns = (table: string, schema = props.schema): Promise<string[]> => {
   const key = `${schema}\u0000${table}`;
   if (!columnsCache.has(key)) {
      const request = Tables.getTableColumns({ uid: props.workspace.uid, schema, table } as { schema: string; table: string })
         .then(({ status, response }) => status === 'success' ? (response as { name: string }[]).map(field => field.name) : [])
         .catch(() => [] as string[]);
      columnsCache.set(key, request);
      request.then(columns => {
         if (!columns.length) columnsCache.delete(key);
      });
   }
   return columnsCache.get(key);
};

const completionProvider: SqlCompletionProvider = {
   getEntities: () => entities.value,
   getTableColumns: async (table: string, schema?: string) => {
      if (!props.workspace) return null;
      // A schema written in the query is asked directly: the tables of other schemas load only when expanded
      if (schema && schema !== props.schema) return fetchColumns(table, schema);
      if (!tableNames.value.has(table)) return null;
      return fetchColumns(table);
   },
   getSchemaElements: async (schema: string) => {
      const structure = props.workspace?.structure ?? [];
      const innerSchemas = structure
         .filter(s => s.attached?.name === schema && s.name.startsWith(`${schema}.`))
         .map(s => ({ name: s.name.slice(schema.length + 1), type: 'schema' as const }));
      if (!structure.some(s => s.name === schema)) return innerSchemas.length ? innerSchemas : null;
      // The explorer loads the elements of a schema only when it is opened
      await ensureSchemaLoaded({ uid: props.workspace.uid, schema });
      const loaded = props.workspace.structure.find(s => s.name === schema);
      return [...loaded ? schemaElements(loaded) : [], ...innerSchemas];
   },
   getQueryColumns: async (query: string) => {
      if (!props.workspace) return [];
      const words = new Set(query.replaceAll(/[.'"`]/g, ' ').split(/\s+/).filter(Boolean));
      const tables = [...tableNames.value].filter(table => words.has(table));
      const columns = await Promise.all(tables.map(table => fetchColumns(table)));
      return [...new Set(columns.flat())];
   }
};

const buildCompletion = () => sqlCompletion({
   definition: dialectDefinition.value,
   provider: completionProvider,
   activateOnTyping: autoComplete.value
});

watch(() => props.modelValue, value => {
   value = value ?? '';
   if (view && value !== view.state.doc.toString())
      setValue(value);
});

// After the text: with both replaced (e.g. by a save) the marks of the old one never show
watch(() => props.original, original => {
   view?.dispatch({ effects: setOriginal(original ?? null) });
});

watch(editorTheme, () => {
   view?.dispatch({ effects: theme.reconfigure(buildEditorTheme(editorTheme.value)) });
});

watch(editorFontSize, () => {
   view?.dispatch({ effects: fontSize.reconfigure(buildFontTheme(editorFontSize.value)) });
});

watch(autoComplete, () => {
   view?.dispatch({ effects: completion.reconfigure(buildCompletion()) });
});

watch(lineWrap, () => {
   view?.dispatch({ effects: wrap.reconfigure(lineWrap.value ? EditorView.lineWrapping : []) });
});

watch(editorIndentation, () => {
   view?.dispatch({ effects: indent.reconfigure(indentationExtension(editorIndentation.value)) });
});

watch(autoCloseBrackets, () => {
   view?.dispatch({ effects: brackets.reconfigure(autoCloseBracketsExtension(autoCloseBrackets.value)) });
});

watch(() => props.readOnly, () => {
   view?.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(props.readOnly)) });
});

onMounted(() => {
   view = new EditorView({
      parent: editorEl.value,
      state: EditorState.create({
         doc: props.modelValue ?? '',
         extensions: [
            breakpoints(),
            flashLinesExtension,
            baseSetup({
               label: t('application.queryEditor'),
               lineMarks: props.original === undefined ? [] : changedLines(props.original)
            }),
            hasActions.value ? editorActions(actionsEl) : [],
            props.formattable ? formatAction.of(format) : [],
            dialectDefinition.value.dialect,
            completion.of(buildCompletion()),
            theme.of(buildEditorTheme(editorTheme.value)),
            fontSize.of(buildFontTheme(editorFontSize.value)),
            wrap.of(lineWrap.value ? EditorView.lineWrapping : []),
            indent.of(indentationExtension(editorIndentation.value)),
            brackets.of(autoCloseBracketsExtension(autoCloseBrackets.value)),
            readOnly.of(EditorState.readOnly.of(props.readOnly)),
            EditorView.updateListener.of(update => {
               if (update.docChanged)
                  emit('update:modelValue', update.state.doc.toString());
            })
         ]
      })
   });

   if (props.autoFocus) {
      setTimeout(() => {
         view?.focus();
      }, 20);
   }
});

onBeforeUnmount(() => {
   view?.destroy();
   view = null;
});

const getValue = () => view ? view.state.doc.toString() : props.modelValue ?? '';

const setValue = (value: string) => {
   if (!view) return;
   view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value ?? '' } });
};

const getSelectedText = () => {
   if (!view) return '';
   const { from, to } = view.state.selection.main;
   return view.state.sliceDoc(from, to);
};

const getCursorIndex = () => view ? view.state.selection.main.head : 0;

const focus = () => view?.focus();

/** Selects a part of the content, scrolled into sight, and focuses the editor */
const selectRange = (from: number, to: number) => {
   if (!view) return;
   const length = view.state.doc.length;
   view.dispatch({
      selection: { anchor: Math.min(from, length), head: Math.min(to, length) },
      effects: EditorView.scrollIntoView(Math.min(from, length), { y: 'center' })
   });
   view.focus();
};

const resize = () => view?.requestMeasure();

const format = () => {
   if (!view || props.readOnly) return;
   const value = view.state.doc.toString();
   if (!value) return;

   try {
      setValue(formatQuery(value, props.workspace?.customizations?.formatterLanguage, {
         keywordCase: formatKeywordCase.value,
         indent: editorIndentation.value
      }));
   }
   catch { // The formatter can't parse some statements (e.g. procedural bodies of some engines): leave the text as is
   }
};

const flashLines = (lines: number[]) => {
   if (view) flashEditorLines(view, lines);
};

defineExpose<EditorApi>({
   flashLines,
   getValue,
   setValue,
   getSelectedText,
   getCursorIndex,
   selectRange,
   focus,
   resize,
   format
});
</script>

<style lang="scss">
.editor-wrapper {
  .editor {
    width: 100%;
    overflow: hidden;

    // border-box: the border stays inside the height computed by the tab
    &.editor-bordered {
      box-sizing: border-box;
      border-top: var(--border-width) solid var(--border);
    }
  }
}
</style>
