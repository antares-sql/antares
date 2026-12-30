<template>
   <BaseContextMenu :context-event="contextEvent" @close-context="emit('close-context')">
      <div v-if="hasRows" class="context-element">
         <span class="d-flex">
            <BaseIcon
               icon-name="copy"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.copyColumn') }}</span>
         <BaseIcon
            icon-name="chevron-right"
            class="mt-1"
            :size="18"
         />
         <div class="context-submenu">
            <div
               v-tooltip="{ content: t('database.valuesNotCopyable'), disabled: canCopyValues, placement: 'right' }"
               class="context-element"
               :class="{ 'is-busy': !canCopyValues }"
               :aria-disabled="canCopyValues ? undefined : 'true'"
               @click="canCopyValues && copyValues('sql')"
            >
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1"
                     :rotate="90"
                     :size="18"
                  /> {{ t('database.sqlList') }}
               </span>
            </div>
            <div
               v-tooltip="{ content: t('database.valuesNotCopyable'), disabled: canCopyValues, placement: 'right' }"
               class="context-element"
               :class="{ 'is-busy': !canCopyValues }"
               :aria-disabled="canCopyValues ? undefined : 'true'"
               @click="canCopyValues && copyValues('lines')"
            >
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1"
                     :rotate="90"
                     :size="18"
                  /> {{ t('database.onePerLine') }}
               </span>
            </div>
         </div>
      </div>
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
import { ColumnValuesFormat } from '@/libs/columnValues';

const { t } = useI18n();

/** Context menu of a column header: its values, its width and, in the table data tabs, the visible columns */
defineProps<{
   contextEvent: MouseEvent;
   /** Columns can be hidden (table data tabs) */
   canChooseColumns: boolean;
   /** False for the last visible column */
   canHide: boolean;
   hasHidden: boolean;
   hasRows?: boolean;
   /** False for binary and spatial columns */
   canCopyValues?: boolean;
}>();

const emit = defineEmits(['close-context', 'action', 'copy-values']);

const copyValues = (format: ColumnValuesFormat) => {
   emit('copy-values', format);
   emit('close-context');
};

const run = (action: 'fit' | 'hide' | 'show-only' | 'show-all') => {
   emit('action', action);
   emit('close-context');
};
</script>
