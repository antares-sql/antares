<template>
   <BaseContextMenu
      class="input-context"
      keep-focus
      :context-event="props.contextEvent"
      @close-context="closeContext"
   >
      <template v-if="slots.default">
         <!-- Actions of the editor the menu was opened on, before the edit commands -->
         <slot />
         <div class="context-separator" role="separator" />
      </template>
      <div
         class="context-element"
         :class="{ 'disabled': !canCut }"
         @mousedown.prevent
         @click.stop="run('cut')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="scissors"
               :size="18"
            /> {{ t('general.cut') }}</span>
      </div>
      <div
         class="context-element"
         :class="{ 'disabled': !canCopy }"
         @mousedown.prevent
         @click.stop="run('copy')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="copy"
               :size="18"
            /> {{ t('general.copy') }}</span>
      </div>
      <div
         class="context-element"
         :class="{ 'disabled': !canPaste }"
         @mousedown.prevent
         @click.stop="run('paste')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="clipboard"
               :size="18"
            /> {{ t('general.paste') }}</span>
      </div>
      <div class="context-separator" role="separator" />
      <div
         class="context-element"
         :class="{ 'disabled': !hasText }"
         @mousedown.prevent
         @click.stop="run('selectAll')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="select-all"
               :size="18"
            /> {{ t('general.selectAll') }}</span>
      </div>
      <div
         v-if="format"
         class="context-element"
         :class="{ 'disabled': !canFormat }"
         @mousedown.prevent
         @click.stop="canFormat && runFormat()"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="brush"
               :size="18"
            /> {{ t('general.format') }}</span>
      </div>
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { EditorView } from '@codemirror/view';
import { clipboard, getCurrentWebContents } from '@electron/remote';
import { useSlots } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { formatAction } from '@/libs/editor/editorActions';

const { t } = useI18n();
const slots = useSlots();

const props = defineProps<{
   contextEvent: MouseEvent;
   /** The input, textarea or contenteditable root the menu was opened on */
   target: HTMLElement;
}>();

const emit = defineEmits(['close-context']);

const isField = props.target instanceof HTMLInputElement || props.target instanceof HTMLTextAreaElement;
const field = props.target as HTMLInputElement | HTMLTextAreaElement;

// A code editor renders only the visible lines: its state tells the selection and the text
const editorDom = props.target.closest<HTMLElement>('.cm-editor');
const editor = editorDom ? EditorView.findFromDOM(editorDom) : null;

const isEditable = isField ? !field.readOnly && !field.disabled : props.target.isContentEditable;

const hasSelection = (() => {
   if (editor) return !editor.state.selection.main.empty;
   if (!isField) return !!window.getSelection()?.toString();
   // Inputs like number or email don't expose their selection: the commands decide
   if (field.selectionStart === null) return !!field.value;
   return field.selectionStart !== field.selectionEnd;
})();

// Chromium never copies a password field
const isPassword = isField && field.type === 'password';

const canCopy = hasSelection && !isPassword;
const canCut = canCopy && isEditable;
const canPaste = isEditable && !!clipboard.readText();
const hasText = editor ? editor.state.doc.length > 0 : isField ? !!field.value : !!props.target.textContent;

// Only the editors with the "format" button have it
const format = editor?.state.facet(formatAction) ?? null;
const canFormat = hasText && !editor?.state.readOnly;

const closeContext = () => {
   emit('close-context');
};

/** Runs an edit command on the element the menu was opened on, like the native menu roles */
const run = (command: 'cut' | 'copy' | 'paste' | 'selectAll') => {
   closeContext();
   props.target.focus();
   if (editor && command === 'selectAll') // The DOM selection would cover only the rendered lines
      editor.dispatch({ selection: { anchor: 0, head: editor.state.doc.length } });
   else
      getCurrentWebContents()[command]();
};

const runFormat = () => {
   closeContext();
   props.target.focus();
   format();
};
</script>

<style lang="scss">
// Opened on fields of dialogs too: above modals and notifications
.context.input-context {
   z-index: 1000;
}
</style>
