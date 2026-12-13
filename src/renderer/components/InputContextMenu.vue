<template>
   <BaseContextMenu
      class="input-context"
      keep-focus
      :context-event="props.contextEvent"
      @close-context="closeContext"
   >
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
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { clipboard, getCurrentWebContents } from '@electron/remote';
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';

const { t } = useI18n();

const props = defineProps<{
   contextEvent: MouseEvent;
   /** The input, textarea or contenteditable root the menu was opened on */
   target: HTMLElement;
}>();

const emit = defineEmits(['close-context']);

const isField = props.target instanceof HTMLInputElement || props.target instanceof HTMLTextAreaElement;
const field = props.target as HTMLInputElement | HTMLTextAreaElement;

const isEditable = isField ? !field.readOnly && !field.disabled : props.target.isContentEditable;

const hasSelection = (() => {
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
const hasText = isField ? !!field.value : !!props.target.textContent;

const closeContext = () => {
   emit('close-context');
};

/** Runs an edit command on the element the menu was opened on, like the native menu roles */
const run = (command: 'cut' | 'copy' | 'paste' | 'selectAll') => {
   closeContext();
   props.target.focus();
   getCurrentWebContents()[command]();
};
</script>

<style lang="scss">
// Opened on fields of dialogs too: above modals and notifications
.context.input-context {
   z-index: 1000;
}
</style>
