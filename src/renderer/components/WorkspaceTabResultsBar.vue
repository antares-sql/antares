<template>
   <div class="workspace-results-bar">
      <div class="workspace-results-info">
         <slot />
      </div>
      <div class="workspace-results-actions">
         <slot name="actions" />
         <button
            v-if="summary"
            :disabled="disabled || exporting"
            class="btn btn-dark btn-sm results-summary"
            :title="t('database.dataSummaryHint')"
            aria-haspopup="dialog"
            @click="emit('summary')"
         >
            <BaseIcon icon-name="chart-kpi" :size="20" />
            <span class="results-action-label">{{ t('database.summary') }}</span>
         </button>
         <div class="dropdown dropdown-right table-dropdown">
            <button
               :disabled="disabled"
               class="btn btn-dark btn-sm dropdown-toggle"
               :title="t('general.copy')"
               tabindex="0"
            >
               <BaseIcon icon-name="copy" :size="20" />
               <span class="results-action-label">{{ t('general.copy') }}</span>
               <BaseIcon icon-name="caret-down" :size="20" />
            </button>
            <ul class="menu text-left">
               <li
                  v-for="format in formats"
                  :key="format.value"
                  class="menu-item"
               >
                  <a
                     v-button
                     role="menuitem"
                     tabindex="-1"
                     class="c-hand"
                     @click="emit('copy', format.value)"
                  >{{ format.label }}</a>
               </li>
               <slot name="copy-items" />
            </ul>
         </div>
         <button
            v-if="exporting"
            ref="cancelButton"
            class="btn btn-dark btn-sm cancel-export"
            :title="t('database.cancelExport')"
            @click="emit('cancel-export')"
         >
            <BaseIcon
               icon-name="refresh"
               class="rotate"
               :size="20"
            />
            <span class="results-action-label">{{ t('general.cancel') }}</span>
         </button>
         <div v-else class="dropdown dropdown-right table-dropdown">
            <button
               ref="exportButton"
               :disabled="disabled"
               class="btn btn-dark btn-sm dropdown-toggle"
               :title="t('database.export')"
               tabindex="0"
            >
               <BaseIcon icon-name="file+up" :size="20" />
               <span class="results-action-label">{{ t('database.export') }}</span>
               <BaseIcon icon-name="caret-down" :size="20" />
            </button>
            <ul class="menu text-left">
               <li
                  v-for="format in formats"
                  :key="format.value"
                  class="menu-item"
               >
                  <a
                     v-button
                     role="menuitem"
                     tabindex="-1"
                     class="c-hand"
                     @click="emit('export', format.value)"
                  >{{ format.label }}</a>
               </li>
               <li v-if="parquet" class="menu-item">
                  <a
                     v-button
                     role="menuitem"
                     tabindex="-1"
                     class="c-hand"
                     @click="emit('export-parquet')"
                  >{{ t('database.parquetAllRows') }}</a>
               </li>
               <slot name="export-items" />
            </ul>
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { ExportFormat } from '@/libs/exportRows';

/**
 * Bar above a results grid (query and table data tabs): what describes or acts on the results
 * (duration, counts, pagination in the default slot; copy and export on the right, after the `actions` slot).
 * `parquet`: the engine can write all the rows to a Parquet file, not only the ones shown; it can take a while (`exporting`).
 * `summary`: the engine can summarize the columns, over all the rows.
 * `copy-items` and `export-items`: more menu items after the formats (e.g. the chart image)
 */
const props = defineProps({
   disabled: { type: Boolean, default: false },
   parquet: { type: Boolean, default: false },
   exporting: { type: Boolean, default: false },
   summary: { type: Boolean, default: false }
});

const emit = defineEmits<{
   copy: [format: ExportFormat];
   export: [format: ExportFormat];
   'export-parquet': [];
   'cancel-export': [];
   summary: [];
}>();

const { t } = useI18n();

const exportButton = useTemplateRef<HTMLButtonElement>('exportButton');
const cancelButton = useTemplateRef<HTMLButtonElement>('cancelButton');

// The two buttons replace each other: the keyboard focus goes from one to the other
watch(() => props.exporting, async exporting => {
   const replaced = exporting ? exportButton.value?.parentElement : cancelButton.value;
   if (!isKeyboardModality() || !replaced?.contains(document.activeElement)) return;
   await nextTick();
   (exporting ? cancelButton : exportButton).value?.focus();
});

const formats = computed<{ value: ExportFormat; label: string }[]>(() => [
   { value: 'json', label: 'JSON' },
   { value: 'csv', label: 'CSV' },
   { value: 'php', label: t('application.phpArray') },
   { value: 'sql', label: 'SQL INSERT' },
   { value: 'md', label: 'Markdown' }
]);
</script>

<style lang="scss">
.workspace-results-bar {
  container-type: inline-size;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-height: 34px;
  padding: 0.2rem 0.6rem;
  border-top: 1px solid var(--border);

  .workspace-results-info {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    min-width: 0;
    white-space: nowrap;

    .d-flex {
      align-items: center;
    }
  }

  .workspace-results-actions {
    display: flex;
    gap: 0.4rem;
    margin-left: auto;

    .btn {
      display: flex;
      align-items: center;
      gap: 0.2rem;
      padding-right: 0.1rem;
    }

    .cancel-export,
    .results-summary {
      padding-right: 0.4rem;
    }

    // Grid | Chart: no caret, same padding on both sides
    .result-view .btn {
      padding-right: 0.3rem;
      padding-left: 0.3rem;
    }
  }

  // Narrow tab: icons only
  @container (max-width: 800px) {
    .results-summary .results-action-label {
      display: none;
    }
  }

  @container (max-width: 560px) {
    .results-action-label {
      display: none;
    }
  }
}
</style>
