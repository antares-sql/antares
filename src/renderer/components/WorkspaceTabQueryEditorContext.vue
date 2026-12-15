<template>
   <InputContextMenu
      :context-event="props.contextEvent"
      :target="props.target"
      @close-context="closeContext"
   >
      <div
         class="context-element"
         @mousedown.prevent
         @click.stop="action('run')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="play"
               :size="18"
            /> {{ t('general.run') }}</span>
      </div>
      <div
         class="context-element"
         :class="{ 'disabled': !props.hasSelection }"
         @mousedown.prevent
         @click.stop="action('run-selection')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="select-all+play"
               :size="18"
            /> {{ t('application.runSelectedQuery') }}</span>
      </div>
      <div
         class="context-element"
         :class="{ 'disabled': !props.hasQueryAtCursor }"
         @mousedown.prevent
         @click.stop="action('run-at-cursor')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="text-cursor+play"
               :size="18"
            /> {{ t('application.runQueryAtCursor') }}</span>
      </div>
      <div
         class="context-element"
         @mousedown.prevent
         @click.stop="action('clear')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="eraser"
               :size="18"
            /> {{ t('general.clear') }}</span>
      </div>
      <div class="context-separator" role="separator" />
      <div
         v-if="props.hasFile"
         class="context-element"
         :class="{ 'disabled': !props.isChanged }"
         @mousedown.prevent
         @click.stop="action('save-file')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="save+check"
               :size="18"
            /> {{ t('application.saveFile') }}</span>
      </div>
      <div
         class="context-element"
         :class="{ 'disabled': props.isEmpty }"
         @mousedown.prevent
         @click.stop="action('save-file-as')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="save+plus"
               :size="18"
            /> {{ t('application.saveFileAs') }}</span>
      </div>
      <div
         class="context-element"
         @mousedown.prevent
         @click.stop="action('open-file')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="folder-open"
               :size="18"
            /> {{ t('application.openFile') }}</span>
      </div>
   </InputContextMenu>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import InputContextMenu from '@/components/InputContextMenu.vue';

const { t } = useI18n();

const props = defineProps<{
   contextEvent: MouseEvent;
   /** Content element of the query editor */
   target: HTMLElement;
   hasSelection: boolean;
   hasQueryAtCursor: boolean;
   /** The tab is linked to a .sql file: "Save file" is offered only then */
   hasFile: boolean;
   /** The query or chart differs from the linked file */
   isChanged: boolean;
   isEmpty: boolean;
}>();

const emit = defineEmits(['close-context', 'run', 'run-selection', 'run-at-cursor', 'clear', 'save-file', 'save-file-as', 'open-file']);

const closeContext = () => {
   emit('close-context');
};

const action = (name: 'run' | 'run-selection' | 'run-at-cursor' | 'clear' | 'save-file' | 'save-file-as' | 'open-file') => {
   closeContext();
   emit(name);
};
</script>
