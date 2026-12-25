<template>
   <BaseContextMenu :context-event="contextEvent" @close-context="emit('close-context')">
      <div class="context-element" @click="run('fit')">
         <span class="d-flex">
            <BaseIcon
               icon-name="arrows-horizontal"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.fitColumnWidth') }}
         </span>
      </div>
      <div
         v-if="canChooseColumns && canHide"
         class="context-element"
         @click="run('hide')"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="eye+ban"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.hideColumn') }}
         </span>
      </div>
      <div
         v-if="canChooseColumns"
         class="context-element"
         @click="run('show-only')"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="eye"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.showOnlyThisColumn') }}
         </span>
      </div>
      <div
         v-if="hasHidden"
         class="context-element"
         @click="run('show-all')"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="table+eye"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.showAllColumns') }}
         </span>
      </div>
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';

const { t } = useI18n();

/** Context menu of a column header: its width and, in the table data tabs, the visible columns */
defineProps<{
   contextEvent: MouseEvent;
   /** Columns can be hidden (table data tabs) */
   canChooseColumns: boolean;
   /** False for the last visible column */
   canHide: boolean;
   hasHidden: boolean;
}>();

const emit = defineEmits(['close-context', 'action']);

const run = (action: 'fit' | 'hide' | 'show-only' | 'show-all') => {
   emit('action', action);
   emit('close-context');
};
</script>
